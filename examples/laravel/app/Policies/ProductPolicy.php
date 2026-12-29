<?php

namespace App\Policies;

use App\Models\Product;
use App\Models\User;

class ProductPolicy
{
    /** @var list<string> */
    public const EDITABLE_FIELDS = ['name', 'price', 'qty', 'status', 'active'];

    public function viewAny(User $user): bool
    {
        return $user->organization_id !== null;
    }

    public function view(User $user, Product $product): bool
    {
        return (int) $user->organization_id === (int) $product->organization_id;
    }

    public function create(User $user): bool
    {
        return $user->organization_id !== null;
    }

    public function updateField(User $user, Product $product, string $field): bool
    {
        if (! $this->view($user, $product)) {
            return false;
        }

        return in_array($field, self::EDITABLE_FIELDS, true);
    }

    public function delete(User $user, Product $product): bool
    {
        return $this->view($user, $product);
    }
}
