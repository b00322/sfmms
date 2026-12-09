using System.Diagnostics;
using System.Numerics;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using AssetsTools.NET.Extra;

namespace SfmExtractor;

internal static class MapExtractor
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly string Version = typeof(Program).Assembly.GetName().Version!.ToString(3);

    public static JsonObject Extract(string gameDir, string selector, string outputRoot)
    {
        var timer = Stopwatch.StartNew();
        gameDir = Path.GetFullPath(gameDir);
        outputRoot = Path.GetFullPath(outputRoot);
        EnsureOutsideGame(gameDir, outputRoot);
        var map = Resolve(gameDir, selector);
        EnsureOutsideGame(Path.GetDirectoryName(map.SourcePath)!, outputRoot);
        var id = string.Concat(map.Id.Select(c => char.IsLetterOrDigit(c) || c is '-' or '_' ? c : '_'));
        if (id.Length > 80)
            id = id[..80];
        var directory = Path.Combine(outputRoot, $"{id}_{map.ContentHash[..16]}");
        EnsureOutsideGame(gameDir, directory);
        Directory.CreateDirectory(outputRoot);

        using var gate = AcquireLock(directory + ".lock");
        var sceneGlb = Path.Combine(directory, "scene.glb");
        var collidersGlb = Path.Combine(directory, "colliders.glb");
        var metaJson = Path.Combine(directory, "meta.json");
        if (ValidGlb(Path.Combine(directory, "boundaries.glb")) && File.Exists(Path.Combine(directory, "pois.json")) &&
            ReadCache(metaJson, sceneGlb, collidersGlb, map) is { } cached)
        {
            cached["cacheHit"] = true;
            cached["elapsedMs"] = timer.Elapsed.TotalMilliseconds;
            return cached;
        }

        var staging = directory + "." + Guid.NewGuid().ToString("N");
        Directory.CreateDirectory(staging);
        try
        {
            object response;
            using (var assets = new UnityAssets(map.SourcePath, map.SceneIndex >= 0 ? null : Path.Combine(staging, ".unpacked.bundle")))
            using (var scene = new GlbWriter(Path.Combine(staging, ".scene.bin")))
            using (var colliders = new GlbWriter(Path.Combine(staging, ".colliders.bin")))
            using (var boundaries = new GlbWriter(Path.Combine(staging, ".boundaries.bin")))
            {
                var warnings = new List<string>(map.Warnings);
                var exporter = new UnityScene(assets, scene, colliders, warnings);
                if (map.SceneIndex >= 0)
                    exporter.Export(assets.Open($"level{map.SceneIndex}"));
                else
                {
                    foreach (var name in assets.SerializedFiles())
                    {
                        var file = assets.Open(name);
                        if (file.file.GetAssetsOfType(AssetClassID.GameObject).Any())
                            exporter.Export(file);
                    }
                }

                if (scene.MeshCount == 0)
                    throw new InvalidDataException($"No renderable static geometry in '{map.SceneName}'. {string.Join(" | ", warnings.Take(8))}");
                scene.Save(Path.Combine(staging, "scene.glb"));
                colliders.Save(Path.Combine(staging, "colliders.glb"));
                exporter.ExportBoundaries(boundaries);
                boundaries.Save(Path.Combine(staging, "boundaries.glb"));
                File.WriteAllText(Path.Combine(staging, "pois.json"), JsonSerializer.Serialize(new { schemaVersion = "1.0.0", pois = exporter.Pois }, Json));
                var center = (scene.Min + scene.Max) / 2;
                var size = scene.Max - scene.Min;
                var entry = map.EntryPos;
                var origin = exporter.Pois.FirstOrDefault(poi => poi.Type == "portal") ?? exporter.Pois.FirstOrDefault();
                var position = entry is null ? (origin?.Location() ?? new Vector3(center.X, scene.Min.Y, center.Z)) + Vector3.UnitY * 1.6f
                    : new Vector3((float)entry.X, (float)entry.Y + 1.6f, (float)entry.Z);
                var yaw = (float)(map.EntryYaw ?? 0) * MathF.PI / 180;
                var target = exporter.Pois.FirstOrDefault(poi => Vector2.DistanceSquared(new(poi.X, poi.Z), new(position.X, position.Z)) > 4)?.Location() ?? center;
                var lookAt = entry is null ? new Vector3(target.X, position.Y, target.Z) : position + new Vector3(MathF.Sin(yaw), 0, MathF.Cos(yaw));
                if (lookAt == position) lookAt += Vector3.UnitZ;
                response = new
                {
                    schemaVersion = "1.0.0", extractorVersion = Version, mapId = map.Id,
                    map.StageType, map.SourceType, map.SceneName, map.ContentHash, cacheHit = false,
                    elapsedMs = timer.Elapsed.TotalMilliseconds, cacheDir = directory,
                    files = new { sceneGlb, collidersGlb, metaJson },
                    bounds = new { min = Vec(scene.Min), max = Vec(scene.Max), center = Vec(center), size = Vec(size) },
                    coordinateSystem = new { unityHandedness = "left", gltfHandedness = "right", axisConversion = "negateX",
                        loaderOffset = Vec(Vector3.Zero), loaderRotationYDeg = 0 },
                    defaultCamera = new { position = Vec(position), lookAt = Vec(lookAt) },
                    stats = new { scene.MeshCount, scene.VertexCount, scene.TriangleCount, scene.MaterialCount, scene.TextureCount,
                        exporter.TerrainCount, colliderCount = colliders.NodeCount, colliderTriangleCount = colliders.TriangleCount },
                    warnings = warnings.Distinct().ToArray()
                };
            }

            File.Delete(Path.Combine(staging, ".unpacked.bundle"));
            var result = JsonSerializer.SerializeToNode(response, Json)!.AsObject();
            File.WriteAllText(Path.Combine(staging, "meta.json"), result.ToJsonString());
            if (Directory.Exists(directory))
            {
                // Publish metadata last so an interrupted replacement cannot count as a hit.
                File.Delete(metaJson);
                File.Move(Path.Combine(staging, "scene.glb"), sceneGlb, true);
                File.Move(Path.Combine(staging, "colliders.glb"), collidersGlb, true);
                File.Move(Path.Combine(staging, "boundaries.glb"), Path.Combine(directory, "boundaries.glb"), true);
                File.Move(Path.Combine(staging, "pois.json"), Path.Combine(directory, "pois.json"), true);
                File.Move(Path.Combine(staging, "meta.json"), metaJson);
            }
            else
                Directory.Move(staging, directory);
            return result;
        }
        finally
        {
            if (Directory.Exists(staging))
                Directory.Delete(staging, true);
        }
    }

    private static void EnsureOutsideGame(string gameDir, string output)
    {
        var relative = Path.GetRelativePath(gameDir, output);
        if (!Path.IsPathRooted(relative) && relative != ".." && !relative.StartsWith(".." + Path.DirectorySeparatorChar))
            throw new ArgumentException("The cache must be outside the game and source directories.");
        for (var path = output; path is not null; path = Path.GetDirectoryName(path))
            if (Directory.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new ArgumentException($"Cache paths cannot traverse a reparse point: {path}");
    }

    private static FileStream AcquireLock(string path)
    {
        var timeout = Stopwatch.StartNew();
        while (true)
        {
            try
            {
                return new FileStream(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None,
                    1, FileOptions.DeleteOnClose);
            }
            catch (IOException exception) when ((exception.HResult & 0xffff) is 32 or 33 && timeout.Elapsed.TotalMinutes < 5)
            {
                Thread.Sleep(100);
            }
        }
    }

    internal static JsonObject? ReadCache(string meta, string scene, string colliders, MapDescriptor map)
    {
        if (!File.Exists(meta) || !ValidGlb(scene) || !ValidGlb(colliders))
            return null;
        try
        {
            var value = JsonNode.Parse(File.ReadAllText(meta))!.AsObject();
            var files = value["files"]?.AsObject();
            return (string?)value["contentHash"] == map.ContentHash && (string?)value["extractorVersion"] == Version
                && (string?)value["sourceType"] == map.SourceType && (string?)value["mapId"] == map.Id
                && (string?)files?["sceneGlb"] == scene && (string?)files?["collidersGlb"] == colliders
                && (string?)files?["metaJson"] == meta ? value : null;
        }
        catch (Exception exception) when (exception is JsonException or InvalidOperationException or NullReferenceException)
        {
            return null;
        }
    }

    private static bool ValidGlb(string path)
    {
        if (!File.Exists(path))
            return false;
        using var reader = new BinaryReader(File.OpenRead(path));
        return reader.BaseStream.Length >= 20 && reader.ReadUInt32() == 0x46546c67
            && reader.ReadUInt32() == 2 && reader.ReadUInt32() == reader.BaseStream.Length;
    }

    private static MapDescriptor Resolve(string gameDir, string selector)
    {
        if (selector.EndsWith(".bundle", StringComparison.OrdinalIgnoreCase))
        {
            var path = Path.GetFullPath(selector);
            using var stream = File.OpenRead(path);
            var hash = Convert.ToHexString(SHA256.HashData(stream)).ToLowerInvariant();
            var id = Path.GetFileNameWithoutExtension(path);
            return new(id, id, id, "customBundle", id, path, null, null, null, null, hash, []);
        }
        var (maps, warnings, _) = MapScanner.Discover(gameDir);
        return maps.FirstOrDefault(map => map.Id.Equals(selector, StringComparison.OrdinalIgnoreCase))
            ?? throw new InvalidDataException($"No map with id '{selector}'. {string.Join(" | ", warnings)}");
    }

    // Library already has the +2000 X/Z translation in the serialized scene. Izakaya is authored at its runtime origin.

    private static object Vec(Vector3 value) => new { x = value.X, y = value.Y, z = value.Z };
}
