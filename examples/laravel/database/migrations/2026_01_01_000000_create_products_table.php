<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('products', function (Blueprint $table): void {
            $table->string('id', 64)->primary();
            $table->unsignedBigInteger('organization_id')->index();
            $table->unsignedBigInteger('version')->default(1);
            $table->string('name', 255);
            $table->unsignedBigInteger('price')->nullable();
            $table->unsignedInteger('qty')->default(0);
            $table->string('status', 32)->default('Tersedia');
            $table->boolean('active')->default(true);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('products');
    }
};
