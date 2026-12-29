<?php

use App\Http\Controllers\ProductGridController;
use Illuminate\Support\Facades\Route;

// Pasang di routes/web.php atau routes/api.php dengan middleware autentikasi & CSRF aplikasi Anda
Route::middleware(['auth'])->prefix('api')->group(function (): void {
    Route::get('/products', [ProductGridController::class, 'index'])->name('api.products.index');
    Route::post('/products', [ProductGridController::class, 'store'])->name('api.products.store');
    Route::patch('/products/{id}', [ProductGridController::class, 'update'])->name('api.products.update');
    Route::delete('/products/{id}', [ProductGridController::class, 'destroy'])->name('api.products.destroy');
});
