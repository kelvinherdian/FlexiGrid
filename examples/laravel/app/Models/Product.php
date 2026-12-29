<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Product extends Model
{
    public $incrementing = false;
    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'organization_id',
        'version',
        'name',
        'price',
        'qty',
        'status',
        'active',
    ];

    protected $casts = [
        'organization_id' => 'integer',
        'version' => 'integer',
        'price' => 'integer',
        'qty' => 'integer',
        'active' => 'boolean',
    ];

    /**
     * Canonical RemoteRow payload expected by FlexiGrid Adapter.
     *
     * @return array<string, string|int|bool|null>
     */
    public function toGridRow(): array
    {
        return [
            'id' => (string) $this->id,
            'version' => (string) $this->version,
            'name' => (string) $this->name,
            'price' => $this->price !== null ? (int) $this->price : null,
            'qty' => (int) $this->qty,
            'status' => (string) $this->status,
            'active' => (bool) $this->active,
        ];
    }
}
