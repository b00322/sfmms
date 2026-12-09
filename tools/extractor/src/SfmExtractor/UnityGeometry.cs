using System.Buffers.Binary;
using System.Numerics;
using AssetsTools.NET;

namespace SfmExtractor;

internal sealed record Geometry(Vector3[] Positions, Vector3[]? Normals, Vector2[]? Uvs, int[][] Parts);

internal static class UnityGeometry
{
    public static Vector3 Vector(AssetTypeValueField field) =>
        new(field["x"].AsFloat, field["y"].AsFloat, field["z"].AsFloat);

    public static byte[] Bytes(AssetTypeValueField field)
    {
        if (field.IsDummy)
            return [];
        if (!field["Array"].IsDummy)
            field = field["Array"];
        if (field.Value.ValueType == AssetValueType.ByteArray)
            return field.AsByteArray;
        return field.Children.Select(item => item.AsByte).ToArray();
    }

    private static int Width(int format) => format switch
    {
        0 or 10 or 11 => 4,
        1 or 4 or 5 or 8 or 9 => 2,
        2 or 3 or 6 or 7 => 1,
        _ => throw new InvalidDataException($"Unknown vertex format {format}.")
    };

    private static float Component(ReadOnlySpan<byte> value, int format) => format switch
    {
        0 => BinaryPrimitives.ReadSingleLittleEndian(value),
        1 => (float)BinaryPrimitives.ReadHalfLittleEndian(value),
        2 => value[0] / 255f,
        3 => Math.Max(-1, (sbyte)value[0] / 127f),
        4 => BinaryPrimitives.ReadUInt16LittleEndian(value) / 65535f,
        5 => Math.Max(-1, BinaryPrimitives.ReadInt16LittleEndian(value) / 32767f),
        6 => value[0],
        7 => (sbyte)value[0],
        8 => BinaryPrimitives.ReadUInt16LittleEndian(value),
        9 => BinaryPrimitives.ReadInt16LittleEndian(value),
        10 => BinaryPrimitives.ReadUInt32LittleEndian(value),
        11 => BinaryPrimitives.ReadInt32LittleEndian(value),
        _ => throw new InvalidDataException($"Unknown vertex format {format}.")
    };

    internal sealed class VertexBuffer
    {
        private readonly (int Stream, int Offset, int Format, int Dimension)[] channels;
        private readonly int[] strides;
        private readonly int[] offsets;
        private readonly byte[] bytes;
        public int Count { get; }

        public VertexBuffer(UnityAssets assets, AssetTypeValueField mesh)
        {
            var data = mesh["m_VertexData"];
            Count = data["m_VertexCount"].AsInt;
            channels = data["m_Channels"]["Array"].Children.Select(channel => (
                (int)channel["stream"].AsByte, (int)channel["offset"].AsByte,
                (int)channel["format"].AsByte, channel["dimension"].AsByte & 15)).ToArray();
            strides = new int[channels.Select(channel => channel.Stream).DefaultIfEmpty(-1).Max() + 1];
            foreach (var channel in channels.Where(value => value.Dimension > 0))
                strides[channel.Stream] = Math.Max(strides[channel.Stream], channel.Offset + Width(channel.Format) * channel.Dimension);
            offsets = new int[strides.Length];
            for (var i = 1; i < offsets.Length; i++)
                offsets[i] = checked((offsets[i - 1] + Count * strides[i - 1] + 15) & ~15);
            bytes = Count == 0 ? [] : Bytes(data["m_DataSize"]);
            if (Count != 0 && bytes.Length == 0)
                bytes = assets.StreamData(mesh["m_StreamData"]);
        }

        public int Dimension(int channel) => channel < channels.Length ? channels[channel].Dimension : 0;

        public float Read(int channelIndex, int vertex, int component)
        {
            var channel = channels[channelIndex];
            var offset = offsets[channel.Stream] + vertex * strides[channel.Stream] + channel.Offset + component * Width(channel.Format);
            return Component(bytes.AsSpan(offset), channel.Format);
        }
    }

    public static Geometry? Mesh(UnityAssets assets, AssetTypeValueField mesh)
    {
        var vertices = new VertexBuffer(assets, mesh);
        var count = vertices.Count;
        if (count == 0 || vertices.Dimension(0) < 3)
            return null;
        var Read = vertices.Read;
        var positions = new Vector3[count];
        var normals = vertices.Dimension(1) >= 3 ? new Vector3[count] : null;
        var uvs = vertices.Dimension(4) >= 2 ? new Vector2[count] : null;
        for (var i = 0; i < count; i++)
        {
            positions[i] = new(Read(0, i, 0), Read(0, i, 1), Read(0, i, 2));
            if (normals is not null)
                normals[i] = new(Read(1, i, 0), Read(1, i, 1), Read(1, i, 2));
            if (uvs is not null)
                uvs[i] = new(Read(4, i, 0), 1 - Read(4, i, 1));
        }

        var indexData = Bytes(mesh["m_IndexBuffer"]);
        var indexWidth = mesh["m_IndexFormat"].AsInt == 0 ? 2 : 4;
        var parts = mesh["m_SubMeshes"]["Array"].Children.Select(part =>
        {
            if (part["topology"].AsInt != 0)
                return [];
            var first = part["firstByte"].AsInt;
            var indexCount = part["indexCount"].AsInt;
            var baseVertex = part["baseVertex"].AsInt;
            var indices = new int[indexCount];
            for (var i = 0; i < indices.Length; i++)
            {
                var index = indexData.AsSpan(first + i * indexWidth);
                indices[i] = checked(baseVertex + (indexWidth == 2
                    ? BinaryPrimitives.ReadUInt16LittleEndian(index) : BinaryPrimitives.ReadInt32LittleEndian(index)));
                if ((uint)indices[i] >= count)
                    throw new InvalidDataException("Mesh index is outside the vertex buffer.");
            }
            return indices;
        }).ToArray();
        return new(positions, normals, uvs, parts);
    }

    public static Geometry Slice(Geometry mesh, int first, int count)
    {
        var remap = new Dictionary<int, int>();
        var sourceIndices = new List<int>();
        var parts = mesh.Parts.Skip(first).Take(count).Select(part =>
        {
            var indices = new int[part.Length];
            for (var i = 0; i < indices.Length; i++)
            {
                var source = part[i];
                if (!remap.TryGetValue(source, out var target))
                {
                    target = sourceIndices.Count;
                    sourceIndices.Add(source);
                    remap.Add(source, target);
                }
                indices[i] = target;
            }
            return indices;
        }).ToArray();
        return new(sourceIndices.Select(index => mesh.Positions[index]).ToArray(),
            mesh.Normals is null ? null : sourceIndices.Select(index => mesh.Normals[index]).ToArray(),
            mesh.Uvs is null ? null : sourceIndices.Select(index => mesh.Uvs[index]).ToArray(), parts);
    }

    public static Geometry Terrain(int resolution, Vector3 scale, short[] heights)
    {
        if (resolution < 2 || heights.Length != checked(resolution * resolution))
            throw new InvalidDataException($"Invalid terrain heightmap ({resolution} with {heights.Length} samples).");
        var extent = resolution - 1;
        if (resolution > 513 && (extent & (extent - 1)) == 0)
            return AdaptiveTerrain(resolution, scale, heights);
        var grid = resolution;
        var positions = new Vector3[grid * grid];
        var uvs = new Vector2[positions.Length];
        var indices = new int[checked((grid - 1) * (grid - 1) * 6)];
        var index = 0;
        for (var z = 0; z < grid; z++)
        for (var x = 0; x < grid; x++)
        {
            var vertex = z * grid + x;
            positions[vertex] = new(x * scale.X, heights[vertex] * scale.Y / 32766f, z * scale.Z);
            uvs[vertex] = new(x / (float)(grid - 1), 1 - z / (float)(grid - 1));
            if (x == grid - 1 || z == grid - 1)
                continue;
            indices[index++] = vertex;
            indices[index++] = vertex + grid;
            indices[index++] = vertex + 1;
            indices[index++] = vertex + 1;
            indices[index++] = vertex + grid;
            indices[index++] = vertex + grid + 1;
        }
        return new(positions, null, uvs, [indices]);
    }

    private static Geometry AdaptiveTerrain(int resolution, Vector3 scale, short[] heights)
    {
        const float maxHeightError = 0.02f;
        var extent = resolution - 1;
        var heightUnit = scale.Y / 32766f;
        var leaves = new List<(int X, int Z, int Step)>();
        var horizontal = new SortedSet<int>?[resolution];
        var vertical = new SortedSet<int>?[resolution];
        void Corner(int x, int z)
        {
            (horizontal[z] ??= []).Add(x);
            (vertical[x] ??= []).Add(z);
        }
        bool Fits(int x, int z, int step)
        {
            var start = z * resolution + x;
            var first = heights[start];
            var right = heights[start + step];
            var upper = heights[start + step * resolution];
            var diagonal = heights[start + step * resolution + step];
            for (var row = 0; row <= step; row++)
            for (var column = 0; column <= step; column++)
            {
                var u = column / (float)step;
                var v = row / (float)step;
                var expected = column + row <= step ? first + u * (right - first) + v * (upper - first)
                    : diagonal + (1 - u) * (upper - diagonal) + (1 - v) * (right - diagonal);
                if (MathF.Abs((expected - heights[start + row * resolution + column]) * heightUnit) > maxHeightError) return false;
            }
            return true;
        }
        void Subdivide(int x, int z, int step)
        {
            if (step > 1 && (step > 32 || !Fits(x, z, step)))
            {
                var half = step / 2;
                Subdivide(x, z, half);
                Subdivide(x + half, z, half);
                Subdivide(x, z + half, half);
                Subdivide(x + half, z + half, half);
                return;
            }
            leaves.Add((x, z, step));
            Corner(x, z);
            Corner(x + step, z);
            Corner(x, z + step);
            Corner(x + step, z + step);
        }
        Subdivide(0, 0, extent);

        var positions = new List<Vector3>();
        var uvs = new List<Vector2>();
        var indices = new List<int>();
        var vertices = new Dictionary<int, int>();
        int Vertex(int x, int z)
        {
            var key = z * resolution + x;
            if (vertices.TryGetValue(key, out var index)) return index;
            vertices.Add(key, index = positions.Count);
            positions.Add(new(x * scale.X, heights[key] * heightUnit, z * scale.Z));
            uvs.Add(new(x / (float)extent, 1 - z / (float)extent));
            return index;
        }
        var perimeter = new List<int>();
        foreach (var (x, z, step) in leaves)
        {
            var right = x + step;
            var upper = z + step;
            if (step == 1)
            {
                var first = Vertex(x, z);
                var leftTop = Vertex(x, upper);
                var rightBottom = Vertex(right, z);
                var last = Vertex(right, upper);
                indices.AddRange([first, leftTop, rightBottom, rightBottom, leftTop, last]);
                continue;
            }
            perimeter.Clear();
            foreach (var row in vertical[x]!.GetViewBetween(z, upper - 1)) perimeter.Add(Vertex(x, row));
            foreach (var column in horizontal[upper]!.GetViewBetween(x, right - 1)) perimeter.Add(Vertex(column, upper));
            foreach (var row in vertical[right]!.GetViewBetween(z + 1, upper).Reverse()) perimeter.Add(Vertex(right, row));
            foreach (var column in horizontal[z]!.GetViewBetween(x + 1, right).Reverse()) perimeter.Add(Vertex(column, z));
            var center = Vertex(x + step / 2, z + step / 2);
            for (var index = 0; index < perimeter.Count; index++)
                indices.AddRange([center, perimeter[index], perimeter[(index + 1) % perimeter.Count]]);
        }
        return new(positions.ToArray(), null, uvs.ToArray(), [indices.ToArray()]);
    }

    public static Geometry Box(Vector3 size)
    {
        var half = size / 2;
        Vector3[] vertices = [
            new(-half.X,-half.Y,-half.Z), new(half.X,-half.Y,-half.Z),
            new(half.X,-half.Y,half.Z), new(-half.X,-half.Y,half.Z),
            new(-half.X,half.Y,-half.Z), new(half.X,half.Y,-half.Z),
            new(half.X,half.Y,half.Z), new(-half.X,half.Y,half.Z)];
        return new(vertices, null, null,
            [[0,1,2,0,2,3, 4,7,6,4,6,5, 0,4,5,0,5,1, 1,5,6,1,6,2, 2,6,7,2,7,3, 3,7,4,3,4,0]]);
    }

    public static Geometry Capsule(float radius, float height, int direction)
    {
        const int segments = 24;
        const int rings = 16;
        var half = Math.Max(0, height / 2 - radius);
        var positions = new Vector3[(rings + 2) * segments];
        var parts = new List<int>();
        for (var ring = 0; ring <= rings + 1; ring++)
        {
            var upper = ring > rings / 2;
            var latitude = ((upper ? ring - 1 : ring) / (float)rings - 0.5f) * MathF.PI;
            for (var segment = 0; segment < segments; segment++)
            {
                var longitude = segment * (2 * MathF.PI / segments);
                var x = radius * MathF.Cos(latitude) * MathF.Cos(longitude);
                var z = radius * MathF.Cos(latitude) * MathF.Sin(longitude);
                var y = radius * MathF.Sin(latitude) + (upper ? half : -half);
                var index = ring * segments + segment;
                positions[index] = direction switch { 0 => new(y, -x, z), 2 => new(x, -z, y), _ => new(x, y, z) };
                if (ring > 0)
                {
                    var next = ring * segments + (segment + 1) % segments;
                    parts.AddRange([index - segments, index, next, index - segments, next, next - segments]);
                }
            }
        }
        return new(positions, null, null, [parts.ToArray()]);
    }
}
