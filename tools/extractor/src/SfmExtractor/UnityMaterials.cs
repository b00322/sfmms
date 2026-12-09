using System.Buffers.Binary;
using System.IO.Compression;
using System.Numerics;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AssetRipper.TextureDecoder.Bc;
using AssetRipper.TextureDecoder.Astc;
using AssetRipper.TextureDecoder.Dxt;
using AssetRipper.TextureDecoder.Etc;
using AssetRipper.TextureDecoder.Rgb.Formats;

namespace SfmExtractor;

internal sealed class UnityMaterials(UnityAssets assets, List<string> warnings)
{
    private readonly Dictionary<(AssetsFileInstance, long), Surface> surfaces = [];
    private readonly Dictionary<(AssetsFileInstance, long), byte[]?> textures = [];
    public static readonly Surface Default = new("Default", [0.7f, 0.7f, 0.7f, 1]);

    public Surface Read(AssetsFileInstance file, AssetTypeValueField pointer)
    {
        if (assets.Resolve(file, pointer) is not { } resolved)
            return Default;
        return Read(resolved.File, resolved.Info);
    }

    private Surface Read(AssetsFileInstance file, AssetFileInfo info)
    {
        var resolved = (File: file, Info: info);
        var key = (resolved.File, resolved.Info.PathId);
        if (surfaces.TryGetValue(key, out var result))
            return result;

        var material = assets.Read(resolved.File, resolved.Info);
        var name = material["m_Name"].AsString;
        var properties = material["m_SavedProperties"];
        var colors = Entries(properties["m_Colors"]);
        var floats = Entries(properties["m_Floats"]);
        var ints = Entries(properties["m_Ints"]);
        var maps = Entries(properties["m_TexEnvs"]);
        if (maps.ContainsKey("_FloorPreviewReflection") && maps.ContainsKey("_FloorPreviewLightReflection") && name.StartsWith("Oak coat", StringComparison.OrdinalIgnoreCase))
        {
            foreach (var candidate in file.file.GetAssetsOfType(AssetClassID.Material))
            {
                if (candidate.PathId == info.PathId || assets.Read(file, candidate)["m_Name"].AsString != "OakFloorSatin") continue;
                var baseSurface = Read(file, candidate);
                if (baseSurface.Png is null) continue;
                surfaces.Add(key, baseSurface);
                return baseSurface;
            }
        }
        var color = colors.GetValueOrDefault("_BaseColor") ?? colors.GetValueOrDefault("_Color");
        var tint = color is null ? new float[] { 1, 1, 1, 1 }
            : new[] { "r", "g", "b", "a" }.Select(channel => Math.Clamp(color[channel].AsFloat, 0, 1)).ToArray();
        byte[]? png = null;
        var scale = Vector2.One;
        var offset = Vector2.Zero;
        var main = false;
        foreach (var property in new[] { "_BaseMap", "_MainTex", "_AlbedoMap", "_Diffuse", "_BaseColorMap" })
        {
            if (!maps.TryGetValue(property, out var mapping) || (png = Texture(resolved.File, mapping["m_Texture"])) is null) continue;
            scale = Vector(mapping["m_Scale"], Vector2.One);
            offset = Vector(mapping["m_Offset"], Vector2.Zero);
            main = property == "_MainTex";
            break;
        }
        var queue = material["m_CustomRenderQueue"].IsDummy ? -1 : material["m_CustomRenderQueue"].AsInt;
        var tags = Entries(material["stringTagMap"]);
        var renderType = tags.GetValueOrDefault("RenderType")?.AsString;
        var mode = floats.GetValueOrDefault("_Mode")?.AsFloat ?? 0;
        var mask = renderType == "TransparentCutout" || mode == 1 ||
            floats.GetValueOrDefault("_AlphaClip")?.AsFloat > 0 || queue is >= 2450 and < 2500;
        var blend = renderType == "Transparent" || mode is 2 or 3 ||
            floats.GetValueOrDefault("_Surface")?.AsFloat > 0 || queue >= 3000;
        var doubleSided = floats.GetValueOrDefault("_Cull")?.AsFloat == 0 || ints.GetValueOrDefault("_Cull")?.AsInt == 0;
        var meters = floats.GetValueOrDefault("_Meters")?.AsFloat;
        if (!mask && !blend) tint[3] = 1;
        result = new(name, tint, mask ? "MASK" : blend ? "BLEND" : "OPAQUE",
            Math.Clamp(floats.GetValueOrDefault("_Cutoff")?.AsFloat ?? 0.5f, 0, 1), doubleSided, png,
            scale, offset, meters is > 0 && float.IsFinite(meters.Value) ? meters : null, main);
        surfaces.Add(key, result);
        return result;
    }

    private static Dictionary<string, AssetTypeValueField> Entries(AssetTypeValueField field)
    {
        var entries = new Dictionary<string, AssetTypeValueField>(StringComparer.Ordinal);
        if (!field.IsDummy && !field["Array"].IsDummy)
            foreach (var entry in field["Array"].Children)
                entries[entry["first"].AsString] = entry["second"];
        return entries;
    }

    internal static Vector2 Vector(AssetTypeValueField field, Vector2 fallback) => field.IsDummy
        ? fallback : new(field["x"].AsFloat, field["y"].AsFloat);

    private byte[]? Texture(AssetsFileInstance file, AssetTypeValueField pointer)
    {
        if (assets.Resolve(file, pointer) is not { } resolved ||
            resolved.Info.TypeId != (int)AssetClassID.Texture2D)
            return null;
        var key = (resolved.File, resolved.Info.PathId);
        if (textures.TryGetValue(key, out var png))
            return png;
        var decoded = Decode(resolved.File, resolved.Info);
        png = decoded is null ? null : EncodePng(decoded.Pixels, decoded.Width, decoded.Height);
        textures.Add(key, png);
        return png;
    }

    internal sealed record Image(byte[] Pixels, int Width, int Height);

    internal Image? Decode(AssetsFileInstance file, AssetTypeValueField pointer) =>
        assets.Resolve(file, pointer) is { } resolved && resolved.Info.TypeId == (int)AssetClassID.Texture2D
            ? Decode(resolved.File, resolved.Info) : null;

    private Image? Decode(AssetsFileInstance file, AssetFileInfo info)
    {
        var field = assets.Read(file, info);
        var name = field["m_Name"].AsString;
        try
        {
            var width = field["m_Width"].AsInt;
            var height = field["m_Height"].AsInt;
            var format = field["m_TextureFormat"].AsInt;
            var bytes = UnityGeometry.Bytes(field["image data"]);
            if (bytes.Length == 0)
                bytes = assets.StreamData(field["m_StreamData"]);
            if (width <= 0 || height <= 0 || (long)width * height > 32 * 1024 * 1024)
                throw new InvalidDataException($"Invalid or oversized texture {width}x{height}.");
            var rgba = new byte[checked(width * height * 4)];
            switch (format)
            {
                case 3:
                case 4:
                case 5:
                case 14:
                    var stride = format == 3 ? 3 : 4;
                    for (var pixel = 0; pixel < width * height; pixel++)
                    {
                        var input = pixel * stride;
                        var output = pixel * 4;
                        rgba[output] = bytes[input + (format == 5 ? 1 : format == 14 ? 2 : 0)];
                        rgba[output + 1] = bytes[input + (format == 5 ? 2 : 1)];
                        rgba[output + 2] = bytes[input + (format == 5 ? 3 : format == 14 ? 0 : 2)];
                        rgba[output + 3] = format == 3 ? (byte)255 : bytes[input + (format == 5 ? 0 : 3)];
                    }
                    break;
                case 10: DxtDecoder.DecompressDXT1<ColorRGBA<byte>, byte>(bytes, width, height, rgba.AsSpan()); break;
                case 12: DxtDecoder.DecompressDXT5<ColorRGBA<byte>, byte>(bytes, width, height, rgba.AsSpan()); break;
                case 25: Bc7.Decompress<ColorRGBA<byte>, byte>(bytes, width, height, rgba.AsSpan()); break;
                case 26: Bc4.Decompress<ColorRGBA<byte>, byte>(bytes, width, height, rgba.AsSpan()); break;
                case 27: Bc5.Decompress<ColorRGBA<byte>, byte>(bytes, width, height, rgba.AsSpan()); break;
                case 28 or 29 or 64 or 65: throw new InvalidDataException($"Unity Crunch format {format} is not decoded; using material color.");
                case 34: EtcDecoder.DecompressETC<ColorRGBA<byte>, byte>(bytes, width, height, rgba.AsSpan()); break;
                case 45: EtcDecoder.DecompressETC2<ColorRGBA<byte>, byte>(bytes, width, height, rgba.AsSpan()); break;
                case 46: EtcDecoder.DecompressETC2A1<ColorRGBA<byte>, byte>(bytes, width, height, rgba.AsSpan()); break;
                case 47: EtcDecoder.DecompressETC2A8<ColorRGBA<byte>, byte>(bytes, width, height, rgba.AsSpan()); break;
                case >= 48 and <= 59:
                    int[] sizes = [4, 5, 6, 8, 10, 12];
                    var block = sizes[(format - 48) % sizes.Length];
                    AstcDecoder.DecodeASTC<ColorRGBA<byte>, byte>(bytes, width, height, block, block, rgba.AsSpan());
                    break;
                default: throw new InvalidDataException($"Unsupported Texture2D format {format}.");
            }
            return new(rgba, width, height);
        }
        catch (Exception exception) when (exception is IOException or InvalidDataException or ArgumentException or IndexOutOfRangeException or OverflowException)
        {
            warnings.Add($"Texture {name}: {exception.Message}");
        }
        return null;
    }

    internal static byte[] EncodePng(byte[] rgba, int width, int height, int maximum = 512)
    {
        var scale = Math.Min(1, maximum / (double)Math.Max(width, height));
        var scaledWidth = Math.Max(1, (int)Math.Round(width * scale));
        var scaledHeight = Math.Max(1, (int)Math.Round(height * scale));
        using var png = new MemoryStream();
        png.Write(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
        Span<byte> header = stackalloc byte[13];
        header.Clear();
        BinaryPrimitives.WriteInt32BigEndian(header, scaledWidth);
        BinaryPrimitives.WriteInt32BigEndian(header[4..], scaledHeight);
        header[8] = 8;
        header[9] = 6;
        Chunk(png, "IHDR"u8, header);
        using var compressed = new MemoryStream();
        using (var zlib = new ZLibStream(compressed, CompressionLevel.Fastest, true))
        {
            var row = new byte[1 + scaledWidth * 4];
            for (var y = 0; y < scaledHeight; y++)
            {
                var srcY = height - 1 - y * height / scaledHeight;
                for (var x = 0; x < scaledWidth; x++)
                    rgba.AsSpan((srcY * width + x * width / scaledWidth) * 4, 4).CopyTo(row.AsSpan(1 + x * 4));
                zlib.Write(row);
            }
        }
        Chunk(png, "IDAT"u8, compressed.GetBuffer().AsSpan(0, (int)compressed.Length));
        Chunk(png, "IEND"u8, []);
        return png.ToArray();
    }

    private static void Chunk(Stream stream, ReadOnlySpan<byte> type, ReadOnlySpan<byte> bytes)
    {
        Span<byte> number = stackalloc byte[4];
        BinaryPrimitives.WriteInt32BigEndian(number, bytes.Length);
        stream.Write(number);
        stream.Write(type);
        stream.Write(bytes);
        var crc = uint.MaxValue;
        foreach (var value in type)
            crc = CrcTable[(crc ^ value) & 255] ^ (crc >> 8);
        foreach (var value in bytes)
            crc = CrcTable[(crc ^ value) & 255] ^ (crc >> 8);
        BinaryPrimitives.WriteUInt32BigEndian(number, ~crc);
        stream.Write(number);
    }

    private static readonly uint[] CrcTable = Enumerable.Range(0, 256).Select(value =>
    {
        var crc = (uint)value;
        for (var bit = 0; bit < 8; bit++)
            crc = (crc >> 1) ^ ((crc & 1) == 0 ? 0 : 0xedb88320);
        return crc;
    }).ToArray();
}
