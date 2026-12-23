-- CreateTable
CREATE TABLE "show_posters" (
    "show_name" TEXT NOT NULL,
    "version" TEXT,
    "mime" TEXT,
    "data" BYTEA,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "show_posters_pkey" PRIMARY KEY ("show_name")
);

