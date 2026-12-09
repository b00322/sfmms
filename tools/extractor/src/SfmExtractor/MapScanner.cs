using System.Text.Json;

namespace SfmExtractor;

internal sealed record ScanPosition(double X, double Y, double Z);

internal sealed record MapDescriptor(
    string Id, string DisplayName, string StageType, string SourceType, string SceneName,
    string SourcePath, string? MapJsonPath, string? ThumbnailPath, ScanPosition? EntryPos,
    double? EntryYaw, string ContentHash, string[] Warnings, [property: System.Text.Json.Serialization.JsonIgnore] int SceneIndex = -1);

internal static class MapScanner
{
    public static object Scan(string gameDir)
    {
        var (maps, warnings, unityVersion) = Discover(gameDir);
        gameDir = Path.GetFullPath(gameDir);
        return new
        {
            schemaVersion = "1.0.0",
            extractorVersion = typeof(Program).Assembly.GetName().Version!.ToString(3),
            gameDir,
            unityVersion,
            maps,
            warnings
        };
    }

    internal static (List<MapDescriptor> Maps, List<string> Warnings, string? UnityVersion) Discover(string gameDir)
    {
        gameDir = Path.GetFullPath(gameDir);
        if (!Directory.Exists(gameDir))
            throw new DirectoryNotFoundException($"Game directory not found: {gameDir}");

        var maps = new List<MapDescriptor>();
        var warnings = new List<string>();
        var unityVersion = OfficialMapScanner.Discover(gameDir, maps, warnings);
        DiscoverMods(gameDir, maps, warnings);

        return (maps, warnings, unityVersion);
    }

    private static void DiscoverMods(string gameDir, List<MapDescriptor> maps, List<string> warnings)
    {
        var plugins = Path.Combine(gameDir, "BepInEx", "plugins");
        if (!Directory.Exists(plugins))
            return;

        var ids = new HashSet<string>(maps.Select(map => map.Id), StringComparer.OrdinalIgnoreCase);
        var options = new EnumerationOptions
        {
            RecurseSubdirectories = true,
            IgnoreInaccessible = false,
            AttributesToSkip = FileAttributes.ReparsePoint,
            MatchCasing = MatchCasing.CaseInsensitive
        };
        var candidates = Directory.EnumerateFiles(plugins, "map.json", options)
            .Where(path => string.Equals(Path.GetFileName(Path.GetDirectoryName(Path.GetDirectoryName(path))),
                "Maps", StringComparison.OrdinalIgnoreCase))
            .Where(path => Path.GetRelativePath(plugins, path).Split(Path.DirectorySeparatorChar).Length >= 3)
            .OrderBy(path => path, StringComparer.Ordinal);

        foreach (var path in candidates)
        {
            try
            {
                var map = ReadMod(path, warnings);
                if (map is null)
                    continue;
                if (!ids.Add(map.Id))
                {
                    warnings.Add($"Duplicate map id '{map.Id}': ignored {path}");
                    continue;
                }
                maps.Add(map);
            }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or JsonException or ArgumentException)
            {
                warnings.Add($"Could not read map {path}: {exception.Message}");
            }
        }
    }

    private static MapDescriptor? ReadMod(string path, List<string> warnings)
    {
        var config = File.ReadAllBytes(path);
        var json = config.AsMemory();
        if (json.Span.StartsWith("\uFEFF"u8))
            json = json[3..];
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        var id = ReadString(root, "id");
        var stageType = ReadString(root, "stageType");
        if (id is null || stageType is null)
        {
            warnings.Add($"Map requires non-empty id and stageType: {path}");
            return null;
        }

        var directory = Path.GetDirectoryName(path)!;
        var bundleName = ReadString(root, "sceneBundle") ?? "scene.bundle";
        var bundle = ExistingSibling(directory, bundleName);
        if (bundle is null)
        {
            warnings.Add($"Map '{id}' is missing its scene bundle ({bundleName}): {path}");
            return null;
        }

        var mapWarnings = new List<string>();
        var sceneName = ReadString(root, "sceneName");
        if (sceneName is null)
        {
            sceneName = id;
            mapWarnings.Add("No sceneName declared; using the map id.");
        }

        var x = ReadNumber(root, "entryX");
        var y = ReadNumber(root, "entryY");
        var z = ReadNumber(root, "entryZ");
        var entry = x is not null && y is not null && z is not null
            ? new ScanPosition(x.Value, y.Value, z.Value) : null;

        return new(id, ReadString(root, "displayName") ?? id, stageType, "mod", sceneName, bundle,
            path, ExistingSibling(directory, ReadString(root, "thumbnail")), entry,
            ReadNumber(root, "entryYaw"), ScanContentHash.ForMod(config, bundle), mapWarnings.ToArray());
    }

    private static string? ExistingSibling(string directory, string? name)
    {
        if (name is null || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || Path.GetFileName(name) != name)
            return null;
        var path = Path.Combine(directory, name);
        return File.Exists(path) ? path : null;
    }

    private static string? ReadString(JsonElement root, string key) =>
        root.ValueKind == JsonValueKind.Object && root.TryGetProperty(key, out var value)
        && value.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(value.GetString())
            ? value.GetString() : null;

    private static double? ReadNumber(JsonElement root, string key) =>
        root.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.Number
        && value.TryGetDouble(out var number) && double.IsFinite(number) ? number : null;
}
