using System.Numerics;
using System.Text.Json;
using Xunit;

namespace SfmExtractor.Tests;

public class ExtractorTests
{
    [Fact]
    public void HealthEmitsContractFields()
    {
        using var output = new StringWriter();
        using var error = new StringWriter();
        Assert.Equal(0, Program.Run(["health"], output, error));
        Assert.Empty(error.ToString());

        using var document = JsonDocument.Parse(output.ToString());
        var root = document.RootElement;
        Assert.Equal("1.0.0", root.GetProperty("schemaVersion").GetString());
        Assert.Equal("ok", root.GetProperty("status").GetString());
        Assert.Equal(typeof(Program).Assembly.GetName().Version!.ToString(3), root.GetProperty("extractorVersion").GetString());
        Assert.Equal(Environment.Version.ToString(), root.GetProperty("dotnetRuntime").GetString());
        Assert.Equal(new[] { "2022.3.62f2", "2022.3.62f2c1" },
            root.GetProperty("supportedUnityVersions").EnumerateArray().Select(value => value.GetString()));

        var capabilities = root.GetProperty("capabilities");
        foreach (var name in new[] { "officialDataUnity3d", "modAssetBundle", "terrainMesh", "colliderExport", "textureDecode" })
            Assert.True(capabilities.GetProperty(name).GetBoolean());

        Assert.Empty(root.GetProperty("warnings").EnumerateArray());
    }

    [Theory]
    [InlineData(4.25f, -2.5f, 3.125f, 91.125)]
    [InlineData(-7.07f, 0f, -13.3f, -270.5)]
    public void CoordinatesReflectAndRoundTrip(float x, float y, float z, double yaw)
    {
        const double epsilon = 1e-5;
        var position = new Vector3(x, y, z);
        var normal = Vector3.Normalize(position);
        var rotation = Quaternion.Normalize(new Quaternion(x, y, z, 1));

        Assert.Equal(new Vector3(-x, y, z), CoordinateConverter.Position(position));
        Assert.Equal(new Vector3(-normal.X, normal.Y, normal.Z), CoordinateConverter.Normal(normal));
        Assert.Equal(new Quaternion(rotation.X, -rotation.Y, -rotation.Z, rotation.W), CoordinateConverter.Rotation(rotation));
        Assert.Equal(-yaw, CoordinateConverter.Yaw(yaw));
        Assert.True(Vector3.Distance(position, CoordinateConverter.Position(CoordinateConverter.Position(position))) < epsilon);
        Assert.True(Vector3.Distance(normal, CoordinateConverter.Normal(CoordinateConverter.Normal(normal))) < epsilon);
        var roundTrip = CoordinateConverter.Rotation(CoordinateConverter.Rotation(rotation));
        Assert.True((rotation - roundTrip).Length() < epsilon);
        Assert.True(Math.Abs(yaw - CoordinateConverter.Yaw(CoordinateConverter.Yaw(yaw))) < epsilon);
        Assert.Equal((2, 9, 7), CoordinateConverter.Triangle((2, 7, 9)));
        Assert.Equal((2, 7, 9), CoordinateConverter.Triangle(CoordinateConverter.Triangle((2, 7, 9))));
    }

    [Theory]
    [InlineData("extract", "--out", "cache dir", "--map", "library", "--game-dir", "game dir")]
    public void AcceptsExtractArgumentsInAnyOrder(params string[] args)
    {
        using var output = new StringWriter();
        using var error = new StringWriter();
        Assert.Equal(2, Program.Run(args, output, error));
        Assert.Empty(output.ToString());
        Assert.Contains("Game directory not found:", error.ToString());
    }
}
