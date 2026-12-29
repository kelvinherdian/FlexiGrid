<?php

namespace App\Http\Controllers;

use App\Models\Product;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

class ProductGridController extends Controller
{
    /** @var array<string, string> */
    private const SORTABLE_COLUMNS = [
        'id' => 'id',
        'name' => 'name',
        'price' => 'price',
        'qty' => 'qty',
        'status' => 'status',
        'active' => 'active',
    ];

    /** @var array<string, string> */
    private const FILTERABLE_COLUMNS = [
        'id' => 'id',
        'name' => 'name',
        'price' => 'price',
        'qty' => 'qty',
        'status' => 'status',
        'active' => 'active',
    ];

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Product::class);

        $page = max(1, (int) $request->integer('page', 1));
        $pageSize = min(100, max(1, (int) $request->integer('pageSize', 25)));
        $search = trim((string) $request->query('search', ''));

        $query = Product::query()
            ->where('organization_id', $request->user()->organization_id);

        if ($search !== '') {
            $like = '%' . addcslashes($search, '%_\\') . '%';
            $query->where(function ($q) use ($like): void {
                $q->where('id', 'like', $like)
                    ->orWhere('name', 'like', $like)
                    ->orWhere('status', 'like', $like);
            });
        }

        $filterField = $request->query('filterField');
        $filterRaw = $request->query('filterValue');
        if (is_string($filterField) && isset(self::FILTERABLE_COLUMNS[$filterField]) && is_string($filterRaw)) {
            $decoded = json_decode($filterRaw, true);
            if (json_last_error() === JSON_ERROR_NONE) {
                $column = self::FILTERABLE_COLUMNS[$filterField];
                if ($decoded === null) {
                    $query->whereNull($column);
                } elseif (is_scalar($decoded)) {
                    $query->where($column, '=', $decoded);
                }
            }
        }

        $total = (clone $query)->count();

        $sortField = $request->query('sortField');
        $sortDir = $request->query('sortDirection') === 'desc' ? 'desc' : 'asc';
        if (is_string($sortField) && isset(self::SORTABLE_COLUMNS[$sortField])) {
            $query->orderBy(self::SORTABLE_COLUMNS[$sortField], $sortDir);
        }
        // Deterministic secondary key per docs/INTEGRATION.md
        $query->orderBy('id', 'asc');

        $rows = $query
            ->forPage($page, $pageSize)
            ->get()
            ->map(static fn (Product $p): array => $p->toGridRow())
            ->values();

        return response()->json([
            'rows' => $rows,
            'total' => $total,
        ]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $payload = $request->only(['field', 'value', 'version']);
        $baseValidator = Validator::make($payload, [
            'field' => ['required', 'string', Rule::in(['name', 'price', 'qty', 'status', 'active'])],
            'version' => ['required', 'string', 'regex:/^\d+$/'],
        ]);

        if ($baseValidator->fails()) {
            return response()->json([
                'code' => 'validation',
                'message' => $baseValidator->errors()->first(),
            ], 422);
        }

        $field = (string) $payload['field'];
        $version = (int) $payload['version'];
        $value = $payload['value'] ?? null;

        $fieldRules = match ($field) {
            'name' => ['required', 'string', 'max:255'],
            'price' => ['nullable', 'integer', 'min:0'],
            'qty' => ['required', 'integer', 'min:0'],
            'status' => ['required', 'string', Rule::in(['Tersedia', 'Terbatas'])],
            'active' => ['required', 'boolean'],
        };

        $valueValidator = Validator::make(['value' => $value], ['value' => $fieldRules]);
        if ($valueValidator->fails()) {
            return response()->json([
                'code' => 'validation',
                'message' => $valueValidator->errors()->first('value'),
            ], 422);
        }

        // Scope lookup by organization_id to avoid cross-tenant ID enumeration
        $orgId = $request->user()->organization_id;
        $product = Product::query()
            ->where('id', $id)
            ->where('organization_id', $orgId)
            ->first();
        if (! $product) {
            return response()->json([
                'code' => 'missing',
                'message' => 'Baris tidak ditemukan.',
            ], 404);
        }

        if ($request->user()->cannot('updateField', [$product, $field])) {
            return response()->json([
                'code' => 'forbidden',
                'message' => 'Anda tidak memiliki izin mengubah kolom ini.',
            ], 403);
        }

        $updated = DB::transaction(function () use ($id, $orgId, $field, $value, $version): ?Product {
            $affected = Product::query()
                ->where('id', $id)
                ->where('organization_id', $orgId)
                ->where('version', $version)
                ->update([
                    $field => $value,
                    'version' => DB::raw('version + 1'),
                    'updated_at' => now(),
                ]);

            if ($affected === 0) {
                return null;
            }

            return Product::query()
                ->where('id', $id)
                ->where('organization_id', $orgId)
                ->first();
        });

        if ($updated !== null) {
            return response()->json($updated->toGridRow(), 200);
        }

        // Re-check existence within tenant scope before returning 409 conflict
        $latest = Product::query()
            ->where('id', $id)
            ->where('organization_id', $orgId)
            ->first();
        if (! $latest) {
            return response()->json([
                'code' => 'missing',
                'message' => 'Baris sudah dihapus.',
            ], 404);
        }

        if ($request->user()->cannot('view', $latest)) {
            return response()->json([
                'code' => 'forbidden',
                'message' => 'Akses baca dicabut.',
            ], 403);
        }

        return response()->json([
            'code' => 'conflict',
            'message' => 'Baris sudah berubah.',
            'current' => $latest->toGridRow(),
        ], 409);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorize('create', Product::class);

        $validated = $request->validate([
            'id' => ['required', 'string', 'max:64', 'unique:products,id'],
            'name' => ['required', 'string', 'max:255'],
            'price' => ['nullable', 'integer', 'min:0'],
            'qty' => ['required', 'integer', 'min:0'],
            'status' => ['required', 'string', Rule::in(['Tersedia', 'Terbatas'])],
            'active' => ['required', 'boolean'],
        ]);

        $product = Product::query()->create([
            ...$validated,
            'organization_id' => $request->user()->organization_id,
            'version' => 1,
        ]);

        return response()->json($product->toGridRow(), 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $orgId = $request->user()->organization_id;
        $product = Product::query()
            ->where('id', $id)
            ->where('organization_id', $orgId)
            ->first();
        if (! $product) {
            return response()->json(['code' => 'missing', 'message' => 'Baris tidak ditemukan.'], 404);
        }

        $this->authorize('delete', $product);

        $version = $request->input('version') ?? $request->header('If-Match');
        if (is_string($version) && preg_match('/^\d+$/', $version) === 1) {
            $deleted = Product::query()
                ->where('id', $id)
                ->where('organization_id', $orgId)
                ->where('version', (int) $version)
                ->delete();

            if ($deleted === 0) {
                $latest = Product::query()
                    ->where('id', $id)
                    ->where('organization_id', $orgId)
                    ->first();
                if (! $latest) {
                    return response()->json(['code' => 'missing', 'message' => 'Baris sudah dihapus.'], 404);
                }
                return response()->json([
                    'code' => 'conflict',
                    'message' => 'Baris sudah berubah sebelum dihapus.',
                    'current' => $latest->toGridRow(),
                ], 409);
            }
            return response()->json(null, 204);
        }

        $product->delete();
        return response()->json(null, 204);
    }
}
