using BgRemoverStudio.Models;
using Microsoft.JSInterop;

namespace BgRemoverStudio.Services;

public sealed class BgRemovalService : IAsyncDisposable
{
    private readonly IJSRuntime _jsRuntime;
    private IJSObjectReference? _module;
    private DotNetObjectReference<BgRemovalService>? _dotNetRef;
    private readonly SemaphoreSlim _queueLock = new(1, 1);
    private readonly Dictionary<string, ImageJob> _activeJobs = new();
    private bool _modelReady;

    public BgRemovalService(IJSRuntime jsRuntime)
    {
        _jsRuntime = jsRuntime;
    }

    public event Action? Changed;

    public async Task ProcessAllAsync(IEnumerable<ImageJob> jobs)
    {
        foreach (var job in jobs.Where(j => j.Status is ImageJobStatus.Waiting or ImageJobStatus.Error))
        {
            await ProcessAsync(job, RemovalEngine.Imgly);
        }
    }

    public async Task ProcessAsync(ImageJob job, RemovalEngine engine = RemovalEngine.Imgly)
    {
        await _queueLock.WaitAsync();
        try
        {
            await EnsureModuleAsync();
            _activeJobs[job.Id] = job;
            job.ErrorMessage = null;
            job.Progress = 0;
            job.Engine = engine;

            if (engine == RemovalEngine.Imgly && !_modelReady)
            {
                job.Status = ImageJobStatus.LoadingModel;
                NotifyChanged();
                await _module!.InvokeVoidAsync("initModel", _dotNetRef, job.Id);
                _modelReady = true;
            }
            else if (engine == RemovalEngine.Rmbg2)
            {
                job.Status = ImageJobStatus.LoadingModel;
                NotifyChanged();
                await _module!.InvokeVoidAsync("initRmbg2Model", _dotNetRef, job.Id);
            }

            job.Status = ImageJobStatus.Processing;
            job.Progress = Math.Max(job.Progress, 1);
            NotifyChanged();

            job.ProcessedDataUrl = engine == RemovalEngine.Rmbg2
                ? await _module!.InvokeAsync<string>("removeBackgroundRmbg2", job.OriginalDataUrl, _dotNetRef, job.Id)
                : await _module!.InvokeAsync<string>("removeBackground", job.OriginalDataUrl, _dotNetRef, job.Id);
            job.Progress = 100;
            job.Status = ImageJobStatus.Completed;
        }
        catch (Exception ex)
        {
            job.Status = ImageJobStatus.Error;
            job.ErrorMessage = ex.Message;
        }
        finally
        {
            _activeJobs.Remove(job.Id);
            NotifyChanged();
            _queueLock.Release();
        }
    }

    [JSInvokable]
    public Task ReportProgress(string jobId, int progress, string stage)
    {
        if (_activeJobs.TryGetValue(jobId, out var job))
        {
            job.Progress = Math.Clamp(progress, 0, 100);
            job.Status = stage == "model" ? ImageJobStatus.LoadingModel : ImageJobStatus.Processing;
            NotifyChanged();
        }

        return Task.CompletedTask;
    }

    private async Task EnsureModuleAsync()
    {
        _module ??= await _jsRuntime.InvokeAsync<IJSObjectReference>("import", "./js/bgRemover.js");
        _dotNetRef ??= DotNetObjectReference.Create(this);
    }

    private void NotifyChanged() => Changed?.Invoke();

    public async ValueTask DisposeAsync()
    {
        _queueLock.Dispose();
        _dotNetRef?.Dispose();

        if (_module is not null)
        {
            await _module.DisposeAsync();
        }
    }
}
