using System.Text.Json;
using AssetsTools.NET;
using AssetsTools.NET.Extra;

namespace SfmExtractor;

internal static class OfficialMapScanner
{
    public static string? Discover(string gameDir, List<MapDescriptor> maps, List<string> warnings)
    {
        var path = Path.Combine(gameDir, "SecretFlasherManaka_Data", "data.unity3d");
        if (!File.Exists(path))
        {
            warnings.Add($"Official bundle not found: {path}");
            return null;
        }

        var manager = new AssetsManager();
        try
        {
            // Passing unpackIfPacked: false keeps UnityFS LZ4 decompression block-local.
            var bundle = manager.LoadBundleFile(path, unpackIfPacked: false);
            if (bundle.file.Header?.Signature != "UnityFS" || bundle.file.DataIsCompressed)
                throw new InvalidDataException("Expected a seekable UnityFS bundle.");
            var assets = manager.LoadAssetsFileFromBundle(bundle, "globalgamemanagers", false)
                ?? throw new InvalidDataException("globalgamemanagers was not found in data.unity3d.");
            var unityVersion = assets.file.Metadata.UnityVersion;
            if (!assets.file.Metadata.TypeTreeEnabled)
            {
                manager.LoadClassPackage(Path.Combine(AppContext.BaseDirectory, "classdata.tpk"));
                manager.LoadClassDatabaseFromPackage(unityVersion);
            }

            var settings = assets.file.GetAssetsOfType(AssetClassID.BuildSettings).Single();
            var sceneTemplate = manager.GetTemplateBaseField(assets, settings)?.Children.FirstOrDefault();
            if (sceneTemplate?.Name != "scenes" || settings.ByteSize is 0 or > 1024 * 1024)
                throw new InvalidDataException("Unsupported BuildSettings scene list layout or size.");

            // Read only the leading scenes field. The stripped player asset can omit later
            // BuildSettings fields present in the class database.
            var reader = assets.file.Reader;
            reader.Position = settings.GetAbsoluteByteOffset(assets.file);
            using var settingsStream = new MemoryStream(reader.ReadBytes((int)settings.ByteSize));
            using var settingsReader = new AssetsFileReader(settingsStream) { BigEndian = reader.BigEndian };
            var sceneArray = sceneTemplate.MakeValue(settingsReader)["Array"];
            if (sceneArray.IsDummy)
                throw new InvalidDataException("BuildSettings has no scenes array.");
            var scenes = sceneArray.Children
                .Select(field => Path.GetFileNameWithoutExtension(field.AsString))
                .ToArray();

            using var dictionaryStream = typeof(OfficialMapScanner).Assembly
                .GetManifestResourceStream("SfmExtractor.stages.json")!;
            using var dictionary = JsonDocument.Parse(dictionaryStream);
            var bundleHash = ScanContentHash.SampleBundle(path);
            foreach (var stage in dictionary.RootElement.GetProperty("stages").EnumerateArray())
            {
                if (stage.GetProperty("category").GetString() != "official")
                    continue;

                var id = stage.GetProperty("id").GetString()!;
                var expectedScene = stage.GetProperty("defaultSceneName").GetString()!;
                var sceneIndex = Array.FindIndex(scenes, scene => scene.Equals(expectedScene, StringComparison.OrdinalIgnoreCase));
                if (sceneIndex < 0)
                {
                    warnings.Add($"Official map {id}: scene {expectedScene} not found in BuildSettings.");
                    continue;
                }

                var scene = scenes[sceneIndex];
                var label = stage.GetProperty("labelZh").GetString();
                var englishLabel = id switch
                {
                    "Apart" => "Apartment",
                    "Convenience" => "Convenience Store",
                    "FashionShop" => "Fashion Shop",
                    "ShoppingMall" => "Shopping Mall",
                    "StationFront" => "Station Front",
                    _ => id
                };
                maps.Add(new(id, $"{label} ({englishLabel})", id, "official", scene, path,
                    null, null, null, null, ScanContentHash.ForScene(bundleHash, scene), [], sceneIndex));
            }
            return unityVersion;
        }
        finally
        {
            manager.UnloadAll();
        }
    }
}
