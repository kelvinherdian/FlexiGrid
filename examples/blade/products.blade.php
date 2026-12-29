{{-- Contoh integrasi FlexiGrid 0.1 di Laravel Blade (docs/INTEGRATION.md) --}}
<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="csrf-token" content="{{ csrf_token() }}">
  <title>Daftar produk</title>
  <link rel="stylesheet" href="{{ asset('vendor/flexigrid/flexigrid.css') }}">
</head>
<body>
  <main>
    <h1>Daftar produk</h1>
    <div
      id="products-grid"
      data-endpoint="{{ route('api.products.index') }}"
      data-locale="id-ID"
    ></div>
  </main>

  @vite(['resources/js/products-grid.ts'])
</body>
</html>
