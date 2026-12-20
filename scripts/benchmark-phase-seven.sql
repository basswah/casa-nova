-- Run only in a disposable PostgreSQL database. All objects are temporary.
BEGIN;
CREATE TEMP TABLE bench_products(id uuid PRIMARY KEY, created_at timestamptz NOT NULL,
  archived_at timestamptz, quantity integer NOT NULL);
CREATE TEMP TABLE bench_sales_items(id uuid PRIMARY KEY, so_id uuid NOT NULL, created_at timestamptz NOT NULL);
CREATE TEMP TABLE bench_purchase_items(id uuid PRIMARY KEY, po_id uuid NOT NULL, product_id uuid NOT NULL);
INSERT INTO bench_products
SELECT md5(i::text)::uuid, now() - (i / 20) * interval '1 second',
  CASE WHEN i % 20 = 0 THEN now() END, i % 12 FROM generate_series(1,100000) i;
INSERT INTO bench_sales_items
SELECT md5(i::text)::uuid, md5((i % 10000)::text)::uuid,
  now() - (i / 20) * interval '1 second' FROM generate_series(1,100000) i;
INSERT INTO bench_purchase_items
SELECT md5(i::text)::uuid, md5((i % 10000)::text)::uuid, md5((i % 1000)::text)::uuid
FROM generate_series(1,100000) i;
ANALYZE bench_products;
ANALYZE bench_sales_items;
ANALYZE bench_purchase_items;
-- @measure catalog_before
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id,created_at FROM bench_products
WHERE archived_at IS NULL AND quantity>0 ORDER BY created_at DESC,id DESC LIMIT 500;
-- @measure sales_before
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM bench_sales_items WHERE so_id=md5('42')::uuid;
-- @measure purchase_before
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM bench_purchase_items WHERE po_id=md5('42')::uuid;
-- @measure history_before
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM bench_sales_items ORDER BY created_at DESC,id DESC LIMIT 500;
-- @measure sales_insert_before
SAVEPOINT write_test;
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) INSERT INTO bench_sales_items
SELECT md5(('write-'||i))::uuid,md5('42')::uuid,now() FROM generate_series(1,5000) i;
ROLLBACK TO SAVEPOINT write_test;
RELEASE SAVEPOINT write_test;
-- @measure insert_before
SAVEPOINT write_test;
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) INSERT INTO bench_products
SELECT md5(('write-'||i))::uuid,now(),NULL,1 FROM generate_series(1,5000) i;
ROLLBACK TO SAVEPOINT write_test;
RELEASE SAVEPOINT write_test;
-- @measure indexes
CREATE INDEX ON bench_products(created_at DESC,id DESC);
CREATE INDEX ON bench_sales_items(so_id,created_at DESC,id DESC);
CREATE INDEX ON bench_sales_items(created_at DESC,id DESC);
CREATE INDEX ON bench_purchase_items(po_id,product_id);
ANALYZE bench_products;
ANALYZE bench_sales_items;
ANALYZE bench_purchase_items;
-- @measure catalog_after
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT id,created_at FROM bench_products
WHERE archived_at IS NULL AND quantity>0 ORDER BY created_at DESC,id DESC LIMIT 500;
-- @measure sales_after
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM bench_sales_items WHERE so_id=md5('42')::uuid;
-- @measure purchase_after
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM bench_purchase_items WHERE po_id=md5('42')::uuid;
-- @measure history_after
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT * FROM bench_sales_items ORDER BY created_at DESC,id DESC LIMIT 500;
-- @measure sales_insert_after
SAVEPOINT write_test;
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) INSERT INTO bench_sales_items
SELECT md5(('write-'||i))::uuid,md5('42')::uuid,now() FROM generate_series(1,5000) i;
ROLLBACK TO SAVEPOINT write_test;
RELEASE SAVEPOINT write_test;
-- @measure insert_after
SAVEPOINT write_test;
EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) INSERT INTO bench_products
SELECT md5(('write-'||i))::uuid,now(),NULL,1 FROM generate_series(1,5000) i;
ROLLBACK TO SAVEPOINT write_test;
RELEASE SAVEPOINT write_test;
ROLLBACK;
