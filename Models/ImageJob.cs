using Microsoft.AspNetCore.Components.Forms;

namespace BgRemoverStudio.Models;

public sealed class ImageJob
{
    public string Id { get; } = Guid.NewGuid().ToString("N");
    public string FileName { get; init; } = string.Empty;
    public long Size { get; init; }
    public string ContentType { get; init; } = string.Empty;
    public string OriginalDataUrl { get; set; } = string.Empty;
    public string? ProcessedDataUrl { get; set; }
    public ImageJobStatus Status { get; set; } = ImageJobStatus.Waiting;
    public int Progress { get; set; }
    public string? ErrorMessage { get; set; }
    public RemovalEngine Engine { get; set; } = RemovalEngine.Imgly;

    public string SizeText
    {
        get
        {
            if (Size >= 1024 * 1024)
            {
                return $"{Size / 1024d / 1024d:0.##} MB";
            }

            return $"{Math.Max(1, Size / 1024d):0.#} KB";
        }
    }

    public string StatusText => Status switch
    {
        ImageJobStatus.Waiting => "Bekliyor",
        ImageJobStatus.LoadingModel => $"{EngineLabel} modeli yükleniyor",
        ImageJobStatus.Processing => $"{EngineLabel} işliyor (%{Progress})",
        ImageJobStatus.Completed => $"{EngineLabel} sonucu hazır",
        ImageJobStatus.Error => "Hata",
        _ => "Bekliyor"
    };

    public string EngineLabel => Engine switch
    {
        RemovalEngine.Rmbg2 => "BEN2 Base",
        _ => "IMG.LY hızlı"
    };

    public static bool IsSupported(IBrowserFile file)
    {
        var extension = Path.GetExtension(file.Name).ToLowerInvariant();
        return file.ContentType is "image/jpeg" or "image/png" or "image/webp" or "image/heic" or "image/heif"
            || extension is ".jpg" or ".jpeg" or ".png" or ".webp" or ".heic" or ".heif";
    }
}

public enum ImageJobStatus
{
    Waiting,
    LoadingModel,
    Processing,
    Completed,
    Error
}

public enum RemovalEngine
{
    Imgly,
    Rmbg2
}
