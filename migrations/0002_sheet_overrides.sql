create table if not exists sheet_overrides (
  row_key text primary key,
  sheet text not null,
  color text,
  cliente text,
  mueble text,
  trans text,
  estado text,
  venta text,
  nota text,
  updated_at timestamptz not null default now()
);
