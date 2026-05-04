using Microsoft.JSInterop;

namespace BgRemoverStudio.Services;

public sealed class CanvasService : IAsyncDisposable
{
    private readonly IJSRuntime _jsRuntime;
    private IJSObjectReference? _module;

    public CanvasService(IJSRuntime jsRuntime)
    {
        _jsRuntime = jsRuntime;
    }

    public async Task InitializeAsync(string canvasId)
    {
        await EnsureModuleAsync();
        await _module!.InvokeVoidAsync("initializeCanvas", canvasId);
    }

    public async Task AddImageAsync(string base64Png, double x = 180, double y = 180)
    {
        await EnsureModuleAsync();
        await _module!.InvokeVoidAsync("addImage", base64Png, x, y);
    }

    public async Task BringForwardAsync()
    {
        await EnsureModuleAsync();
        await _module!.InvokeVoidAsync("bringForward");
    }

    public async Task SendBackwardAsync()
    {
        await EnsureModuleAsync();
        await _module!.InvokeVoidAsync("sendBackward");
    }

    public async Task DeleteSelectedAsync()
    {
        await EnsureModuleAsync();
        await _module!.InvokeVoidAsync("deleteSelected");
    }

    public async Task ClearAsync()
    {
        await EnsureModuleAsync();
        await _module!.InvokeVoidAsync("clearCanvas");
    }

    public async Task ExportAsync(string backgroundMode)
    {
        await EnsureModuleAsync();
        await _module!.InvokeVoidAsync("exportCanvas", backgroundMode);
    }

    private async Task EnsureModuleAsync()
    {
        _module ??= await _jsRuntime.InvokeAsync<IJSObjectReference>("import", "./js/canvas.js");
    }

    public async ValueTask DisposeAsync()
    {
        if (_module is not null)
        {
            await _module.DisposeAsync();
        }
    }
}
