using System.Numerics;
using System.Text.Json;

namespace SfmExtractor;

internal sealed record Surface(string Name, float[] Color, string AlphaMode = "OPAQUE",
    float Cutoff = 0.5f, bool DoubleSided = false, byte[]? Png = null,
    Vector2? Scale = null, Vector2? Offset = null, float? Meters = null, bool ProjectMissingUv = false);

internal sealed class GlbWriter : IDisposable
{
    private readonly FileStream binary;
    private readonly BinaryWriter writer;
    private readonly List<object> views = [], accessors = [], materials = [], meshes = [], nodes = [], images = [], textures = [];
    private readonly Dictionary<byte[], int> imageIndices = new(ReferenceEqualityComparer.Instance);
    private readonly Dictionary<Surface, int> materialIndices = new(ReferenceEqualityComparer.Instance);
    private readonly Dictionary<Geometry, List<MeshVariant>> variants = new(ReferenceEqualityComparer.Instance);
    private static readonly Matrix4x4 Mirror = Matrix4x4.CreateScale(-1, 1, 1);
    private bool textureTransform;
    private sealed record MeshVariant(int Index, Surface[] Surfaces, bool Mirrored, Vector3 Min, Vector3 Max);

    public Vector3 Min { get; private set; } = new(float.PositiveInfinity);
    public Vector3 Max { get; private set; } = new(float.NegativeInfinity);
    public int MeshCount => meshes.Count;
    public int NodeCount => nodes.Count;
    public long VertexCount { get; private set; }
    public long TriangleCount { get; private set; }
    public int MaterialCount => materials.Count;
    public int TextureCount => textures.Count;

    public GlbWriter(string temporaryPath)
    {
        binary = new(temporaryPath, FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None,
            65536, FileOptions.DeleteOnClose);
        writer = new(binary);
    }

    private int View(Action write, int? target = null)
    {
        var offset = binary.Position;
        write();
        var length = binary.Position - offset;
        while (binary.Position % 4 != 0)
            writer.Write((byte)0);
        views.Add(new { buffer = 0, byteOffset = offset, byteLength = length, target });
        return views.Count - 1;
    }

    private int Accessor(int view, int componentType, int count, string type, float[]? min = null, float[]? max = null)
    {
        accessors.Add(new { bufferView = view, componentType, count, type, min, max });
        return accessors.Count - 1;
    }

    private int Material(Surface surface)
    {
        if (materialIndices.TryGetValue(surface, out var index))
            return index;
        object? baseColorTexture = null;
        if (surface.Png is { } png)
        {
            if (!imageIndices.TryGetValue(png, out var texture))
            {
                var view = View(() => writer.Write(png));
                images.Add(new { bufferView = view, mimeType = "image/png" });
                texture = textures.Count;
                textures.Add(new { source = images.Count - 1 });
                imageIndices.Add(png, texture);
            }
            object? extensions = null;
            if (surface.Scale is { } scale && surface.Offset is { } offset && (scale != Vector2.One || offset != Vector2.Zero))
            {
                textureTransform = true;
                extensions = new { KHR_texture_transform = new { scale = new[] { scale.X, scale.Y }, offset = new[] { offset.X, 1 - scale.Y - offset.Y } } };
            }
            baseColorTexture = new { index = texture, extensions };
        }
        materials.Add(new
        {
            name = surface.Name, alphaMode = surface.AlphaMode,
            alphaCutoff = surface.AlphaMode == "MASK" ? surface.Cutoff : (float?)null,
            doubleSided = surface.DoubleSided,
            pbrMetallicRoughness = new { baseColorFactor = surface.Color, baseColorTexture, metallicFactor = 0, roughnessFactor = 1 }
        });
        index = materials.Count - 1;
        materialIndices.Add(surface, index);
        return index;
    }

    internal static bool ReverseWinding(Matrix4x4 world) => world.GetDeterminant() > 0;

    public bool Add(string name, Geometry geometry, Matrix4x4 world, Func<int, Surface> surface, object? extras = null)
    {
        if (geometry.Positions.Length == 0 || !geometry.Parts.Any(part => part.Length >= 3))
            return false;
        var surfaces = Enumerable.Range(0, geometry.Parts.Length).Select(surface).ToArray();
        var hasUv = geometry.Uvs is { Length: > 0 } uv && uv.Any(value => value != uv[0]);
        bool Project(Surface item) => item.Png is not null && (item.Meters.HasValue || (item.ProjectMissingUv && !hasUv));
        var mirrored = world.GetDeterminant() < 0;
        var bake = !IsTrs(world);
        var vertexTransform = bake ? world : Matrix4x4.Identity;
        var nodeTransform = bake ? Matrix4x4.Identity : world;
        List<MeshVariant>? meshVariants = null;
        if (!bake && !surfaces.Any(Project))
        {
            if (!variants.TryGetValue(geometry, out meshVariants)) variants.Add(geometry, meshVariants = []);
            foreach (var variant in meshVariants)
            {
                if (variant.Mirrored != mirrored || !variant.Surfaces.SequenceEqual(surfaces, ReferenceEqualityComparer.Instance)) continue;
                AddNode(name, variant, nodeTransform, extras);
                return true;
            }
        }
        var localMin = new Vector3(float.PositiveInfinity);
        var localMax = new Vector3(float.NegativeInfinity);
        var min = new Vector3(float.PositiveInfinity);
        var max = new Vector3(float.NegativeInfinity);
        var view = View(() =>
        {
            foreach (var local in geometry.Positions)
            {
                var unity = Vector3.Transform(local, vertexTransform);
                if (!float.IsFinite(unity.X) || !float.IsFinite(unity.Y) || !float.IsFinite(unity.Z))
                    throw new InvalidDataException($"Non-finite vertex in {name}.");
                localMin = Vector3.Min(localMin, unity);
                localMax = Vector3.Max(localMax, unity);
                var position = CoordinateConverter.Position(unity);
                min = Vector3.Min(min, position);
                max = Vector3.Max(max, position);
                Write(position);
            }
        }, 34962);
        var attributes = new Dictionary<string, int>
        {
            ["POSITION"] = Accessor(view, 5126, geometry.Positions.Length, "VEC3", Array(min), Array(max))
        };
        if (surfaces.Any(item => item.Name != "Collider") && geometry.Normals is { } normals && Matrix4x4.Invert(vertexTransform, out var inverse))
        {
            var normalMatrix = Matrix4x4.Transpose(inverse);
            view = View(() =>
            {
                foreach (var local in normals)
                {
                    var normal = CoordinateConverter.Normal(Vector3.TransformNormal(local, normalMatrix));
                    var length = normal.LengthSquared();
                    Write(length > 0 && float.IsFinite(length) ? Vector3.Normalize(normal) : Vector3.UnitY);
                }
            }, 34962);
            attributes["NORMAL"] = Accessor(view, 5126, normals.Length, "VEC3");
        }
        if (surfaces.Any(item => item.Png is not null) && geometry.Uvs is { } uvs)
        {
            view = View(() =>
            {
                foreach (var uv in uvs)
                {
                    writer.Write(float.IsFinite(uv.X) ? uv.X : 0);
                    writer.Write(float.IsFinite(uv.Y) ? uv.Y : 0);
                }
            }, 34962);
            attributes["TEXCOORD_0"] = Accessor(view, 5126, uvs.Length, "VEC2");
        }

        var primitives = new List<object>();
        var reverse = ReverseWinding(vertexTransform);
        Matrix4x4.Invert(world, out var inverseWorld);
        var worldNormal = Matrix4x4.Transpose(inverseWorld);
        for (var part = 0; part < geometry.Parts.Length; part++)
        {
            var indices = geometry.Parts[part];
            if (indices.Length < 3)
                continue;
            if (indices.Length % 3 != 0)
                throw new InvalidDataException($"Incomplete triangle in {name}.");
            var shortIndices = geometry.Positions.Length < ushort.MaxValue;
            var componentType = shortIndices ? 5123 : 5125;
            void Index(int value)
            {
                if (shortIndices)
                    writer.Write((ushort)value);
                else
                    writer.Write((uint)value);
            }

            var indexView = View(() =>
            {
                for (var i = 0; i < indices.Length; i += 3)
                {
                    Index(indices[i]);
                    Index(indices[i + (reverse ? 2 : 1)]);
                    Index(indices[i + (reverse ? 1 : 2)]);
                }
            }, 34963);
            var indexAccessor = Accessor(indexView, componentType, indices.Length, "SCALAR");
            var material = surfaces[part];
            var partAttributes = attributes;
            if (Project(material))
            {
                var meters = material.Meters ?? 1;
                var first = geometry.Positions[indices[0]];
                var face = Vector3.Cross(geometry.Positions[indices[1]] - first, geometry.Positions[indices[2]] - first);
                var uvView = View(() =>
                {
                    for (var index = 0; index < geometry.Positions.Length; index++)
                    {
                        var position = Vector3.Transform(geometry.Positions[index], world) / meters;
                        var normal = Vector3.Abs(Vector3.TransformNormal(geometry.Normals?[index] ?? face, worldNormal));
                        var horizontal = normal.Y >= normal.X && normal.Y >= normal.Z;
                        writer.Write(horizontal || normal.Z >= normal.X ? position.X : position.Z);
                        writer.Write(1 - (horizontal ? position.Z : position.Y));
                    }
                }, 34962);
                partAttributes = new(attributes) { ["TEXCOORD_0"] = Accessor(uvView, 5126, geometry.Positions.Length, "VEC2") };
            }
            if (!partAttributes.ContainsKey("TEXCOORD_0") && material.Png is not null)
                material = material with { Png = null };
            primitives.Add(new { attributes = partAttributes, indices = indexAccessor, material = Material(material) });
            TriangleCount += indices.Length / 3;
        }

        var created = new MeshVariant(meshes.Count, surfaces, mirrored, localMin, localMax);
        meshVariants?.Add(created);
        meshes.Add(new { name, primitives });
        VertexCount += geometry.Positions.Length;
        AddNode(name, created, nodeTransform, extras);
        return true;
    }

    private static bool IsTrs(Matrix4x4 world)
    {
        if (!Matrix4x4.Decompose(world, out var scale, out var rotation, out var translation)) return false;
        var rebuilt = Matrix4x4.CreateScale(scale) * Matrix4x4.CreateFromQuaternion(rotation) * Matrix4x4.CreateTranslation(translation);
        var delta = world - rebuilt;
        return MathF.Max(new Vector3(delta.M11, delta.M12, delta.M13).Length(),
            MathF.Max(new Vector3(delta.M21, delta.M22, delta.M23).Length(), new Vector3(delta.M31, delta.M32, delta.M33).Length())) < 1e-4f;
    }

    private void AddNode(string name, MeshVariant mesh, Matrix4x4 world, object? extras)
    {
        for (var corner = 0; corner < 8; corner++)
        {
            var point = Vector3.Transform(new Vector3((corner & 1) == 0 ? mesh.Min.X : mesh.Max.X,
                (corner & 2) == 0 ? mesh.Min.Y : mesh.Max.Y, (corner & 4) == 0 ? mesh.Min.Z : mesh.Max.Z), world);
            Min = Vector3.Min(Min, point);
            Max = Vector3.Max(Max, point);
        }
        var transform = Mirror * world * Mirror;
        float[]? matrix = transform.IsIdentity ? null : [transform.M11, transform.M12, transform.M13, transform.M14,
            transform.M21, transform.M22, transform.M23, transform.M24, transform.M31, transform.M32, transform.M33,
            transform.M34, transform.M41, transform.M42, transform.M43, transform.M44];
        nodes.Add(new { name, mesh = mesh.Index, matrix, extras });
    }

    public void Save(string path)
    {
        var json = JsonSerializer.SerializeToUtf8Bytes(new
        {
            asset = new { version = "2.0", generator = "SFM Mission Studio" },
            extensionsUsed = textureTransform ? new[] { "KHR_texture_transform" } : null,
            scene = 0,
            scenes = new[] { new { nodes = nodes.Count == 0 ? null : Enumerable.Range(0, nodes.Count).ToArray() } },
            nodes = Optional(nodes), meshes = Optional(meshes), materials = Optional(materials),
            accessors = Optional(accessors), bufferViews = Optional(views),
            buffers = binary.Length == 0 ? null : new[] { new { byteLength = binary.Length } },
            images = Optional(images), textures = Optional(textures)
        }, new JsonSerializerOptions { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull });
        var padding = (4 - json.Length % 4) % 4;
        var binaryLength = checked((uint)binary.Length);
        using var output = new BinaryWriter(File.Create(path));
        output.Write(0x46546c67u);
        output.Write(2u);
        output.Write(checked((uint)(20 + json.Length + padding + (binaryLength == 0 ? 0 : 8 + binaryLength))));
        output.Write((uint)(json.Length + padding));
        output.Write(0x4e4f534au);
        output.Write(json);
        for (var i = 0; i < padding; i++)
            output.Write((byte)32);
        if (binaryLength > 0)
        {
            output.Write(binaryLength);
            output.Write(0x004e4942u);
            binary.Position = 0;
            binary.CopyTo(output.BaseStream);
        }
    }

    private void Write(Vector3 value)
    {
        writer.Write(value.X);
        writer.Write(value.Y);
        writer.Write(value.Z);
    }

    private static float[] Array(Vector3 value) => [value.X, value.Y, value.Z];
    private static List<object>? Optional(List<object> values) => values.Count > 0 ? values : null;
    public void Dispose() => writer.Dispose();
}
