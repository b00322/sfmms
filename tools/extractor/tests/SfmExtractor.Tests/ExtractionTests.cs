using System.Numerics;
using System.Text.Json.Nodes;
using SharpGLTF.Schema2;
using Xunit;

namespace SfmExtractor.Tests;

public sealed class ExtractionTests : IDisposable
{
    private readonly string directory = Directory.CreateTempSubdirectory("sfm-extract-").FullName;

    [Theory]
    [InlineData(1, 2, 1)]
    [InlineData(-1, 1, 2)]
    public void WritesWindingAccordingToWorldDeterminant(float scaleX, int second, int third)
    {
        var path = Path.Combine(directory, "mesh.glb");
        using (var writer = new GlbWriter(Path.Combine(directory, "mesh.bin")))
        {
            Geometry geometry = new([Vector3.Zero, Vector3.UnitX, Vector3.UnitZ], null, null, [[0, 1, 2]]);
            Assert.True(writer.Add("triangle", geometry, Matrix4x4.CreateScale(scaleX, 1, 1), _ => UnityMaterials.Default));
            Assert.True(writer.Add("second triangle", geometry, Matrix4x4.CreateScale(scaleX, 1, 1) *
                Matrix4x4.CreateTranslation(3, 4, 5), _ => UnityMaterials.Default));
            writer.Save(path);
        }
        var model = ModelRoot.Load(path);
        var shared = Assert.Single(model.LogicalMeshes);
        var mesh = Assert.Single(shared.Primitives);
        var indices = mesh.GetIndices().Select(index => (int)index).ToArray();
        Assert.Equal(new[] { 0, 2, 1 }, indices);
        Assert.Equal(new[] { 0, second, third }, scaleX < 0 ? new[] { indices[0], indices[2], indices[1] } : indices);
        var nodes = model.LogicalNodes;
        Assert.Equal(2, nodes.Count);
        Assert.All(nodes, node => Assert.Same(shared, node.Mesh));
        var local = mesh.GetVertexAccessor("POSITION").AsVector3Array()[1];
        Assert.Equal(-Vector3.UnitX, local);
        Assert.Equal(new Vector3(-scaleX, 0, 0), Vector3.Transform(local, nodes[0].WorldMatrix));
        Assert.Equal(new Vector3(-scaleX - 3, 4, 5), Vector3.Transform(local, nodes[1].WorldMatrix));
    }

    [Fact]
    public void TerrainPreservesAllHeightSamplesAndGridSpacing()
    {
        var terrain = UnityGeometry.Terrain(3, new(0.5f, 8, 2),
            [0, 8191, 16383, -8191, 32766, 0, 0, 0, -16383]);
        Assert.Equal(new Vector3(1, 4, 0), terrain.Positions[2]);
        Assert.Equal(new Vector3(0.5f, 8, 2), terrain.Positions[4]);
        Assert.Equal(new Vector3(1, -4, 4), terrain.Positions[8]);
        var indices = Assert.Single(terrain.Parts);
        Assert.Equal(24, indices.Length);
        Assert.Equal(new[] { 0, 3, 1, 1, 3, 4 }, indices[..6]);
    }

    [Fact]
    public void LargeTerrainReducesFlatAreasAndKeepsLocalHeightFeatures()
    {
        const int resolution = 1025;
        var heights = new short[resolution * resolution];
        heights[514 * resolution + 513] = 32766;
        var terrain = UnityGeometry.Terrain(resolution, new(1, 1, 1), heights);
        Assert.True(terrain.Positions.Length < heights.Length / 50);
        Assert.Contains(new Vector3(513, 1, 514), terrain.Positions);
        Assert.Contains(new Vector3(1024, 0, 1024), terrain.Positions);
        var edges = new Dictionary<(int, int), int>();
        var indices = Assert.Single(terrain.Parts);
        for (var index = 0; index < indices.Length; index += 3)
        for (var corner = 0; corner < 3; corner++)
        {
            var first = indices[index + corner];
            var second = indices[index + (corner + 1) % 3];
            var edge = (Math.Min(first, second), Math.Max(first, second));
            edges[edge] = edges.GetValueOrDefault(edge) + 1;
        }
        foreach (var (edge, count) in edges)
        {
            var first = terrain.Positions[edge.Item1];
            var second = terrain.Positions[edge.Item2];
            var boundary = first.X == second.X && first.X is 0 or 1024 || first.Z == second.Z && first.Z is 0 or 1024;
            Assert.Equal(boundary ? 1 : 2, count);
        }
    }

    [Fact]
    public void CacheRejectsChangedHashVersionAndIncompleteOutputs()
    {
        var metadata = Path.Combine(directory, "meta.json");
        var scene = Path.Combine(directory, "scene.glb");
        var colliders = Path.Combine(directory, "colliders.glb");
        using (var writer = new GlbWriter(Path.Combine(directory, "empty.bin")))
        {
            writer.Save(scene);
            writer.Save(colliders);
        }
        var descriptor = new MapDescriptor("test", "test", "test", "customBundle", "test",
            "test.bundle", null, null, null, null, "hash", []);
        JsonObject payload = new()
        {
            ["contentHash"] = "hash", ["extractorVersion"] = typeof(Program).Assembly.GetName().Version!.ToString(3),
            ["sourceType"] = "customBundle", ["mapId"] = "test",
            ["files"] = new JsonObject { ["sceneGlb"] = scene, ["collidersGlb"] = colliders, ["metaJson"] = metadata }
        };
        File.WriteAllText(metadata, payload.ToJsonString());
        Assert.NotNull(MapExtractor.ReadCache(metadata, scene, colliders, descriptor));
        Assert.Null(MapExtractor.ReadCache(metadata, scene, colliders, descriptor with { ContentHash = "changed" }));
        payload["extractorVersion"] = "0.3.0";
        File.WriteAllText(metadata, payload.ToJsonString());
        Assert.Null(MapExtractor.ReadCache(metadata, scene, colliders, descriptor));
        payload["extractorVersion"] = typeof(Program).Assembly.GetName().Version!.ToString(3);
        File.WriteAllText(metadata, payload.ToJsonString());
        File.WriteAllBytes(colliders, [1, 2, 3]);
        Assert.Null(MapExtractor.ReadCache(metadata, scene, colliders, descriptor));
        File.Delete(colliders);
        Assert.Null(MapExtractor.ReadCache(metadata, scene, colliders, descriptor));
    }

    [Fact]
    public void CustomBundleRejectsCorruptInputWithoutPublishingCache()
    {
        var source = Directory.CreateDirectory(Path.Combine(directory, "source")).FullName;
        var bundle = Path.Combine(source, "custom.bundle");
        File.WriteAllBytes(bundle, [1, 2, 3]);
        var outputRoot = Path.Combine(directory, "cache");
        using var output = new StringWriter();
        using var error = new StringWriter();
        Assert.Equal(2, Program.Run(["extract", "--game-dir", source, "--map", bundle, "--out", outputRoot], output, error));
        Assert.Empty(output.ToString());
        Assert.StartsWith("Extract failed:", error.ToString());
        Assert.Empty(Directory.EnumerateFileSystemEntries(outputRoot));
    }

    public void Dispose() => Directory.Delete(directory, true);
}
