using System.Text.Json;
using Xunit;

namespace SfmExtractor.Tests;

public sealed class ScanTests : IDisposable
{
    private readonly string gameDir = Directory.CreateTempSubdirectory("sfm-scan-").FullName;

    [Fact]
    public void ReadsModMetadataAndResolvesPaths()
    {
        var path = WriteMap("Plugin/Nested/Maps/sample", """
            {
              "id":"sample", "stageType":"TokyoStreet", "sceneName":"SampleScene",
              "displayName":"Sample map", "sceneBundle":"world.bundle", "thumbnail":"thumb.png",
              "entryX":1.2, "entryY":0, "entryZ":-5.23, "entryYaw":45
            }
            """, "world.bundle");
        var directory = Path.GetDirectoryName(path)!;
        var thumbnail = Path.Combine(directory, "thumb.png");
        File.WriteAllText(thumbnail, "thumbnail");

        var map = Assert.Single(Scan().GetProperty("maps").EnumerateArray());
        Assert.Equal("sample", map.GetProperty("id").GetString());
        Assert.Equal("Sample map", map.GetProperty("displayName").GetString());
        Assert.Equal("TokyoStreet", map.GetProperty("stageType").GetString());
        Assert.Equal("mod", map.GetProperty("sourceType").GetString());
        Assert.Equal("SampleScene", map.GetProperty("sceneName").GetString());
        Assert.Equal(path, map.GetProperty("mapJsonPath").GetString());
        Assert.Equal(Path.Combine(directory, "world.bundle"), map.GetProperty("sourcePath").GetString());
        Assert.Equal(thumbnail, map.GetProperty("thumbnailPath").GetString());
        Assert.Equal(45, map.GetProperty("entryYaw").GetDouble());
        var entry = map.GetProperty("entryPos");
        Assert.Equal((1.2, 0, -5.23), (entry.GetProperty("x").GetDouble(),
            entry.GetProperty("y").GetDouble(), entry.GetProperty("z").GetDouble()));
    }

    [Theory]
    [InlineData("""{"stageType":"TokyoStreet"}""")]
    [InlineData("""{"id":"sample"}""")]
    [InlineData("""{"id":"  ","stageType":"TokyoStreet"}""")]
    [InlineData("""{"id":"sample","stageType":1}""")]
    public void RejectsMissingOrInvalidRequiredFields(string config)
    {
        var path = WriteMap("Plugin/Maps/sample", config);
        var scan = Scan();
        Assert.Empty(scan.GetProperty("maps").EnumerateArray());
        Assert.Contains(scan.GetProperty("warnings").EnumerateArray(),
            warning => warning.GetString()!.Contains($"Map requires non-empty id and stageType: {path}"));
    }

    [Fact]
    public void MissingBundleDoesNotHideValidDuplicate()
    {
        WriteMap("A/Maps/sample", Config, bundle: null);
        var validPath = WriteMap("B/Maps/sample", Config);
        var scan = Scan();
        var map = Assert.Single(scan.GetProperty("maps").EnumerateArray());
        Assert.Equal(validPath, map.GetProperty("mapJsonPath").GetString());
        Assert.Equal(JsonValueKind.Null, map.GetProperty("thumbnailPath").ValueKind);
        Assert.Contains(scan.GetProperty("warnings").EnumerateArray(),
            warning => warning.GetString()!.Contains("missing its scene bundle"));
    }

    [Fact]
    public void IgnoresAuxiliaryMapJsonOutsideMapsFolders()
    {
        var path = WriteMap("SFM_Library", Config);
        var scan = Scan();
        Assert.Empty(scan.GetProperty("maps").EnumerateArray());
        Assert.DoesNotContain(scan.GetProperty("warnings").EnumerateArray(),
            warning => warning.GetString()!.Contains(path));
    }

    [Fact]
    public void DuplicateIdRetainsFirstValidMapAndWarns()
    {
        WriteMap("B/Maps/sample", Config);
        var firstPath = WriteMap("A/Maps/sample", Config);
        var scan = Scan();
        var map = Assert.Single(scan.GetProperty("maps").EnumerateArray());
        Assert.Equal(firstPath, map.GetProperty("mapJsonPath").GetString());
        Assert.Contains(scan.GetProperty("warnings").EnumerateArray(),
            warning => warning.GetString()!.Contains("Duplicate map id 'sample'"));
    }

    [Fact]
    public void ContentHashIsStableAndChangesWithConfigOrBundle()
    {
        var path = WriteMap("Plugin/Maps/sample", Config);
        string Hash() => Assert.Single(Scan().GetProperty("maps").EnumerateArray())
            .GetProperty("contentHash").GetString()!;

        var initial = Hash();
        Assert.Equal(initial, Hash());
        File.WriteAllText(path, Config.Replace("SceneA", "SceneB"));
        var afterConfig = Hash();
        Assert.NotEqual(initial, afterConfig);
        var bundle = Path.Combine(Path.GetDirectoryName(path)!, "scene.bundle");
        var timestamp = File.GetLastWriteTimeUtc(bundle);
        File.WriteAllText(bundle, "bundle B");
        File.SetLastWriteTimeUtc(bundle, timestamp);
        Assert.NotEqual(afterConfig, Hash());
    }

    [Fact]
    public void MissingGameDirectoryReturnsErrorWithoutJson()
    {
        using var output = new StringWriter();
        using var error = new StringWriter();
        Assert.Equal(2, Program.Run(["scan", "--game-dir", Path.Combine(gameDir, "missing")], output, error));
        Assert.Empty(output.ToString());
        Assert.Contains("Game directory not found:", error.ToString());
    }

    [Fact]
    public void MalformedMapDoesNotPreventDiscovery()
    {
        var path = WriteMap("A/Maps/broken", "{");
        WriteMap("B/Maps/sample", Config);
        var scan = Scan();
        Assert.Single(scan.GetProperty("maps").EnumerateArray());
        Assert.Contains(scan.GetProperty("warnings").EnumerateArray(),
            warning => warning.GetString()!.StartsWith($"Could not read map {path}:"));
    }

    private const string Config = """{"id":"sample","stageType":"TokyoStreet","sceneName":"SceneA"}""";

    private string WriteMap(string subdirectory, string config, string? bundle = "scene.bundle")
    {
        var directory = Directory.CreateDirectory(Path.Combine(gameDir, "BepInEx", "plugins", subdirectory));
        var path = Path.Combine(directory.FullName, "map.json");
        File.WriteAllText(path, config);
        if (bundle is not null)
            File.WriteAllText(Path.Combine(directory.FullName, bundle), "bundle A");
        return path;
    }

    private JsonElement Scan()
    {
        using var output = new StringWriter();
        using var error = new StringWriter();
        Assert.True(Program.Run(["scan", "--game-dir", gameDir], output, error) == 0, error.ToString());
        Assert.Empty(error.ToString());
        using var json = JsonDocument.Parse(output.ToString());
        return json.RootElement.Clone();
    }

    public void Dispose() => Directory.Delete(gameDir, recursive: true);
}
