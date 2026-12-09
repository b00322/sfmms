using AssetsTools.NET;
using AssetsTools.NET.Extra;

namespace SfmExtractor;

internal sealed class UnityAssets : IDisposable
{
    public readonly AssetsManager Manager = new();
    public readonly BundleFileInstance Bundle;
    public readonly string[] Names;
    private readonly Dictionary<string, AssetsFileInstance> files = new(StringComparer.OrdinalIgnoreCase);
    private string? databaseVersion;
    private readonly string sourceDirectory;

    public UnityAssets(string path, string? unpackPath)
    {
        sourceDirectory = Path.GetDirectoryName(path)!;
        var input = File.OpenRead(path);
        try
        {
            Span<byte> signature = stackalloc byte[8];
            if (input.ReadAtLeast(signature, signature.Length, false) != signature.Length ||
                !signature.SequenceEqual("UnityFS\0"u8))
                throw new InvalidDataException("Expected a UnityFS bundle.");
            input.Position = 0;
            Bundle = Manager.LoadBundleFile(input, unpackIfPacked: false);
            if (Bundle.file.Header?.Signature != "UnityFS")
                throw new InvalidDataException("Expected a seekable UnityFS bundle.");
            if (Bundle.file.DataIsCompressed)
            {
                if (unpackPath is null)
                    throw new InvalidDataException("Official bundle must support block-local reads.");
                using (var writer = new AssetsFileWriter(File.Create(unpackPath)))
                    Bundle.file.Unpack(writer);
                Bundle = Manager.LoadBundleFile(unpackPath, unpackIfPacked: false);
            }
            Names = Bundle.file.BlockAndDirInfo.DirectoryInfos.Select(entry => entry.Name).ToArray();
        }
        catch
        {
            Manager.UnloadAll();
            input.Dispose();
            throw;
        }
    }

    public IEnumerable<string> SerializedFiles() =>
        Names.Where((_, index) => Bundle.file.IsAssetsFile(index));

    public AssetsFileInstance Open(string name)
    {
        if (files.TryGetValue(name, out var file))
            return file;
        file = Manager.LoadAssetsFileFromBundle(Bundle, name, false)
            ?? throw new InvalidDataException($"Missing serialized file {name}.");
        files.Add(name, file);
        return file;
    }

    public AssetTypeValueField Read(AssetsFileInstance file, AssetFileInfo info)
    {
        if (!file.file.Metadata.TypeTreeEnabled && databaseVersion != file.file.Metadata.UnityVersion)
        {
            if (databaseVersion is null)
                Manager.LoadClassPackage(Path.Combine(AppContext.BaseDirectory, "classdata.tpk"));
            databaseVersion = file.file.Metadata.UnityVersion;
            Manager.LoadClassDatabaseFromPackage(databaseVersion);
        }
        return Manager.GetBaseField(file, info);
    }

    public (AssetsFileInstance File, AssetFileInfo Info)? Resolve(AssetsFileInstance file, AssetTypeValueField pointer)
    {
        if (pointer.IsDummy || pointer["m_PathID"].IsDummy)
            return null;
        var pathId = pointer["m_PathID"].AsLong;
        if (pathId == 0)
            return null;
        var fileId = pointer["m_FileID"].AsInt;
        if (fileId != 0)
        {
            var path = file.file.Metadata.Externals[fileId - 1].PathName;
            var name = Basename(path);
            var entry = Names.FirstOrDefault(candidate => Basename(candidate).Equals(name, StringComparison.OrdinalIgnoreCase));
            if (entry is not null)
                file = Open(entry);
            else
            {
                var sibling = Path.Combine(sourceDirectory, name);
                if (!File.Exists(sibling))
                    return null;
                var dependency = Manager.LoadAssetsFile(sibling, false);
                file = dependency;
            }
        }
        var info = file.file.GetAssetInfo(pathId);
        return info is null ? null : (file, info);
    }

    public byte[] StreamData(AssetTypeValueField data)
    {
        if (data.IsDummy || data["size"].IsDummy || data["size"].AsUInt == 0)
            return [];
        var name = Basename(data["path"].AsString);
        var offset = data["offset"].AsLong;
        var size = checked((int)data["size"].AsUInt);
        var entry = Bundle.file.BlockAndDirInfo.DirectoryInfos.FirstOrDefault(value =>
            Basename(value.Name).Equals(name, StringComparison.OrdinalIgnoreCase));
        var result = new byte[size];
        if (entry is not null)
        {
            if (offset < 0 || offset > entry.DecompressedSize - size)
                throw new InvalidDataException($"Stream range outside {name}.");
            var reader = Bundle.file.DataReader;
            reader.Position = entry.Offset + offset;
            reader.BaseStream.ReadExactly(result);
        }
        else
        {
            using var stream = File.OpenRead(Path.Combine(sourceDirectory, name));
            stream.Position = offset;
            stream.ReadExactly(result);
        }
        return result;
    }

    private static string Basename(string path) => Path.GetFileName(path.Replace('\\', '/'));

    public void Dispose() => Manager.UnloadAll();
}
