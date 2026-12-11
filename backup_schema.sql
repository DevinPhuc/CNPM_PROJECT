


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE OR REPLACE FUNCTION "public"."app_set_password_hash"("p_user_id" "uuid", "p_hash" "text") RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  update public.users set password_hash = p_hash where id = p_user_id;
$$;


ALTER FUNCTION "public"."app_set_password_hash"("p_user_id" "uuid", "p_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."app_set_user_active"("p_user_id" "uuid", "p_active" boolean) RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  update public.users set is_active = p_active where id = p_user_id;
$$;


ALTER FUNCTION "public"."app_set_user_active"("p_user_id" "uuid", "p_active" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."app_set_user_roles"("p_user_id" "uuid", "p_roles" "text"[]) RETURNS "void"
    LANGUAGE "sql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  update public.users set roles = p_roles where id = p_user_id;
$$;


ALTER FUNCTION "public"."app_set_user_roles"("p_user_id" "uuid", "p_roles" "text"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."auto_split_vietnamese_name"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $_$
BEGIN
  -- Nếu first_name có chứa khoảng trắng (ví dụ: 'Thị Lan', 'Minh Khoa')
  IF NEW.first_name IS NOT NULL AND position(' ' in NEW.first_name) > 0 THEN
    -- Ghép phần họ cũ với các từ lót tách từ first_name
    NEW.last_name := trim(COALESCE(NEW.last_name, '') || ' ' || regexp_replace(NEW.first_name, '\s+\S+$', ''));
    -- Chỉ giữ lại từ cuối cùng làm first_name (Tên)
    NEW.first_name := regexp_replace(NEW.first_name, '^.*\s+', '');
  END IF;
  
  RETURN NEW;
END;
$_$;


ALTER FUNCTION "public"."auto_split_vietnamese_name"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_goods_receipt"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
    DECLARE
      k text;
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION '% is append-only: DELETE not allowed', TG_TABLE_NAME
          USING ERRCODE = '42501';
      END IF;

      IF (to_jsonb(NEW) - ARRAY['employee_id', 'sup_id', 'status'])
         IS DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['employee_id', 'sup_id', 'status']) THEN
        RAISE EXCEPTION '% is append-only: UPDATE not allowed', TG_TABLE_NAME
          USING ERRCODE = '42501';
      END IF;

      FOREACH k IN ARRAY ARRAY['employee_id', 'sup_id'] LOOP
        IF (to_jsonb(NEW) -> k) IS DISTINCT FROM (to_jsonb(OLD) -> k)
           AND (to_jsonb(NEW) -> k) <> 'null'::jsonb THEN
          RAISE EXCEPTION '%.% can only be cleared', TG_TABLE_NAME, k
            USING ERRCODE = '42501';
        END IF;
      END LOOP;

      IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF OLD.status IS DISTINCT FROM 'pending'
           OR NEW.status NOT IN ('received', 'cancelled') THEN
          RAISE EXCEPTION 'Invalid goods receipt status transition: % to %',
            OLD.status, NEW.status
            USING ERRCODE = '42501';
        END IF;
      END IF;

      RETURN NEW;
    END;
    $$;


ALTER FUNCTION "public"."guard_goods_receipt"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_history_row"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  k text;
  cols text[] := coalesce(tg_argv, '{}'::text[]);
begin
  if tg_op = 'DELETE' then
    raise exception '% is append-only: DELETE not allowed', tg_table_name using errcode = '42501';
  end if;
  if (to_jsonb(new) - cols) is distinct from (to_jsonb(old) - cols) then
    raise exception '% is append-only: UPDATE not allowed', tg_table_name using errcode = '42501';
  end if;
  foreach k in array cols loop
    if (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k)
       and (to_jsonb(new) -> k) <> 'null'::jsonb then
      raise exception '%.% can only be cleared', tg_table_name, k using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;


ALTER FUNCTION "public"."guard_history_row"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_order_item_insert"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not exists (select 1 from public.orders o where o.order_id = new.order_id and o.status = 'pending') then
    raise exception 'order_items: lines can only be added while the order is pending' using errcode = '42501';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."guard_order_item_insert"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_order_row"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'DELETE' then
    raise exception 'orders is append-only: DELETE not allowed' using errcode = '42501';
  end if;
  if (to_jsonb(new) - 'status' - 'updated_at' - 'customer_id' - 'discount_id')
     is distinct from
     (to_jsonb(old) - 'status' - 'updated_at' - 'customer_id' - 'discount_id') then
    raise exception 'Order data is locked after creation (only status can change)' using errcode = '42501';
  end if;
  if (new.customer_id is distinct from old.customer_id and new.customer_id is not null)
     or (new.discount_id is distinct from old.discount_id and new.discount_id is not null) then
    raise exception 'customer_id and discount_id can only be cleared' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
        (old.status = 'pending'    and new.status in ('processing','cancelled'))
     or (old.status = 'processing' and new.status in ('shipped','cancelled'))
     or (old.status = 'shipped'    and new.status in ('delivered','returned'))
     or (old.status = 'delivered'  and new.status = 'returned')) then
    raise exception 'Invalid order status transition: % -> %', old.status, new.status using errcode = '42501';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."guard_order_row"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."guard_payment_row"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'DELETE' then
    raise exception 'payments is append-only: DELETE not allowed' using errcode = '42501';
  end if;
  if (to_jsonb(new) - 'status' - 'paid_at' - 'updated_at')
     is distinct from
     (to_jsonb(old) - 'status' - 'paid_at' - 'updated_at') then
    raise exception 'Payment amount, order_id and method are locked after creation' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
        (old.status = 'pending'   and new.status in ('completed','failed'))
     or (old.status = 'completed' and new.status = 'refunded')) then
    raise exception 'Invalid payment status transition: % -> %', old.status, new.status using errcode = '42501';
  end if;
  if new.paid_at is distinct from old.paid_at
     and not (old.paid_at is null and old.status = 'pending' and new.status = 'completed') then
    raise exception 'paid_at can only be set once, when the payment completes' using errcode = '42501';
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."guard_payment_row"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."snapshot_image_url"("p_variant_id" bigint, "p_pro_id" bigint) RETURNS "text"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select pi.image_url from public.product_images pi
   where pi.variant_id = p_variant_id or pi.pro_id = p_pro_id
   order by coalesce(pi.variant_id = p_variant_id, false) desc, pi.is_primary desc nulls last, pi.img_id
   limit 1;
$$;


ALTER FUNCTION "public"."snapshot_image_url"("p_variant_id" bigint, "p_pro_id" bigint) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."snapshot_invoice_buyer"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare v record;
begin
  select o.cus_name, o.cus_phone, o.address into v from public.orders o where o.order_id = new.order_id;
  if found then
    new.buyer_name := v.cus_name; new.buyer_phone := v.cus_phone; new.buyer_address := v.address;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."snapshot_invoice_buyer"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."snapshot_invoice_detail"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare v record;
begin
  select oi.product_name, oi.material, oi.gemstone, oi.certificate_code, oi.size, oi.image_url
    into v
    from public.invoices i
    join public.order_items oi on oi.order_id = i.order_id
   where i.invoice_id = new.invoice_id and oi.variant_id = new.variant_id
   limit 1;
  if not found then
    select p.name as product_name, pv.material, pv.gemstone, pv.certificate_code, pv.size,
           public.snapshot_image_url(pv.variant_id, pv.pro_id) as image_url
      into v
      from public.product_variants pv
      join public.products p on p.pro_id = pv.pro_id
     where pv.variant_id = new.variant_id;
  end if;
  if found then
    new.product_name := v.product_name;   new.material := v.material;
    new.gemstone := v.gemstone;           new.certificate_code := v.certificate_code;
    new.size := v.size;                   new.image_url := v.image_url;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."snapshot_invoice_detail"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."snapshot_order_item"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare v record;
begin
  select p.name as product_name, pv.material, pv.gemstone, pv.certificate_code, pv.size,
         public.snapshot_image_url(pv.variant_id, pv.pro_id) as image_url
    into v
    from public.product_variants pv
    join public.products p on p.pro_id = pv.pro_id
   where pv.variant_id = new.variant_id;
  if found then
    new.product_name := v.product_name;   new.material := v.material;
    new.gemstone := v.gemstone;           new.certificate_code := v.certificate_code;
    new.size := v.size;                   new.image_url := v.image_url;
  end if;
  return new;
end;
$$;


ALTER FUNCTION "public"."snapshot_order_item"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."transition_goods_receipt"("p_gr_id" bigint, "p_target_status" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE
  current_status text;
BEGIN
  SELECT status
  INTO current_status
  FROM public.goods_receipt
  WHERE gr_id = p_gr_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Goods receipt % was not found', p_gr_id;
  END IF;

  IF p_target_status IS DISTINCT FROM 'received'
     OR current_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Invalid goods receipt status transition: % to %',
      current_status, p_target_status;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.gr_details
    WHERE gr_id = p_gr_id
  ) THEN
    RAISE EXCEPTION 'Goods receipt % has no items', p_gr_id;
  END IF;

  UPDATE public.product_variants AS variant
  SET stock_quantity = COALESCE(variant.stock_quantity, 0) + receipt_items.quantity,
      updated_at = now()
  FROM (
    SELECT variant_id, SUM(quantity)::integer AS quantity
    FROM public.gr_details
    WHERE gr_id = p_gr_id
    GROUP BY variant_id
  ) AS receipt_items
  WHERE variant.variant_id = receipt_items.variant_id;

  UPDATE public.goods_receipt
  SET status = p_target_status
  WHERE gr_id = p_gr_id;

  RETURN jsonb_build_object('id', p_gr_id, 'status', p_target_status);
END;
$$;


ALTER FUNCTION "public"."transition_goods_receipt"("p_gr_id" bigint, "p_target_status" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_updated_at_column"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_updated_at_column"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."cart_items" (
    "cart_item_id" bigint NOT NULL,
    "cart_id" bigint,
    "variant_id" bigint,
    "quantity" integer DEFAULT 1,
    CONSTRAINT "cart_items_quantity_check" CHECK (("quantity" > 0))
);


ALTER TABLE "public"."cart_items" OWNER TO "postgres";


ALTER TABLE "public"."cart_items" ALTER COLUMN "cart_item_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."cart_items_cart_item_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."carts" (
    "cart_id" bigint NOT NULL,
    "status" "text" DEFAULT 'active'::"text",
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "customer_id" "uuid",
    CONSTRAINT "carts_status_check" CHECK (("status" = ANY (ARRAY['empty'::"text", 'active'::"text"])))
);


ALTER TABLE "public"."carts" OWNER TO "postgres";


ALTER TABLE "public"."carts" ALTER COLUMN "cart_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."carts_cart_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."categories" (
    "cat_id" bigint NOT NULL,
    "name" "text",
    "parent_cat_id" bigint,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."categories" OWNER TO "postgres";


ALTER TABLE "public"."categories" ALTER COLUMN "cat_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."categories_cat_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."customer_addresses" (
    "address_id" bigint NOT NULL,
    "recipient_name" "text",
    "phone" "text",
    "address_line" "text",
    "is_default" boolean DEFAULT false,
    "customer_id" "uuid"
);


ALTER TABLE "public"."customer_addresses" OWNER TO "postgres";


ALTER TABLE "public"."customer_addresses" ALTER COLUMN "address_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."customer_addresses_address_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."customers" (
    "user_id" "uuid" NOT NULL,
    "dob" "date",
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."customers" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."discount_by_invoice" (
    "discount_id" bigint NOT NULL,
    "discount_percentage" numeric(5,2),
    "min_total_price" numeric(15,2) DEFAULT 0.00,
    "condition_type" "text",
    CONSTRAINT "discount_by_invoice_condition_type_check" CHECK (("condition_type" = ANY (ARRAY['at_least'::"text", 'exact'::"text"])))
);


ALTER TABLE "public"."discount_by_invoice" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."discount_by_product" (
    "discount_id" bigint NOT NULL,
    "variant_id" bigint NOT NULL,
    "discount_percentage" numeric(5,2)
);


ALTER TABLE "public"."discount_by_product" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."discount_by_voucher" (
    "discount_id" bigint NOT NULL,
    "voucher_name" "text",
    "discount_percentage" numeric(5,2),
    "usage_limit" integer,
    "times_used" integer DEFAULT 0,
    "limit_per_cus" integer DEFAULT 1
);


ALTER TABLE "public"."discount_by_voucher" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."discounts" (
    "discount_id" bigint NOT NULL,
    "name" "text",
    "code" "text",
    "begin_date" "date",
    "end_date" "date",
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."discounts" OWNER TO "postgres";


ALTER TABLE "public"."discounts" ALTER COLUMN "discount_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."discounts_discount_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."employees" (
    "user_id" "uuid" NOT NULL,
    "address" "text",
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."employees" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."goods_receipt" (
    "gr_id" bigint NOT NULL,
    "sup_id" bigint,
    "receipt_date" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "total_amount" numeric(15,2) DEFAULT 0.00,
    "note" "text",
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "employee_id" "uuid",
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    CONSTRAINT "goods_receipt_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'received'::"text", 'cancelled'::"text"])))
);


ALTER TABLE "public"."goods_receipt" OWNER TO "postgres";


ALTER TABLE "public"."goods_receipt" ALTER COLUMN "gr_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."goods_receipt_gr_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."gr_details" (
    "gr_detail_id" bigint NOT NULL,
    "gr_id" bigint,
    "variant_id" bigint,
    "quantity" integer NOT NULL,
    "unit_cost" numeric(15,4),
    "subtotal" numeric(18,2),
    CONSTRAINT "gr_details_quantity_check" CHECK (("quantity" > 0))
);


ALTER TABLE "public"."gr_details" OWNER TO "postgres";


ALTER TABLE "public"."gr_details" ALTER COLUMN "gr_detail_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."gr_details_gr_detail_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."invoice_detail" (
    "invoice_detail_id" bigint NOT NULL,
    "invoice_id" bigint,
    "variant_id" bigint,
    "quantity" integer NOT NULL,
    "unit_price" numeric(15,2) DEFAULT 0.00,
    "subtotal" numeric(15,2) DEFAULT 0.00,
    "product_name" "text",
    "material" "text",
    "gemstone" "text",
    "certificate_code" "text",
    "size" numeric,
    "image_url" "text",
    CONSTRAINT "invoice_detail_quantity_check" CHECK (("quantity" > 0))
);


ALTER TABLE "public"."invoice_detail" OWNER TO "postgres";


ALTER TABLE "public"."invoice_detail" ALTER COLUMN "invoice_detail_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."invoice_detail_invoice_detail_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."invoices" (
    "invoice_id" bigint NOT NULL,
    "order_id" bigint,
    "invoice_date" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "vat_rate" numeric(5,2) DEFAULT 0.00,
    "vat_amount" numeric(15,2) DEFAULT 0.00,
    "discount_amount" numeric(15,2) DEFAULT 0.00,
    "total_price" numeric(15,2) DEFAULT 0.00,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "customer_id" "uuid",
    "employee_id" "uuid",
    "buyer_name" "text",
    "buyer_phone" "text",
    "buyer_address" "text"
);


ALTER TABLE "public"."invoices" OWNER TO "postgres";


ALTER TABLE "public"."invoices" ALTER COLUMN "invoice_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."invoices_invoice_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."order_items" (
    "order_item_id" bigint NOT NULL,
    "order_id" bigint NOT NULL,
    "variant_id" bigint,
    "quantity" integer,
    "unit_price" numeric(15,2) DEFAULT 0.00,
    "subtotal" numeric(15,2) DEFAULT 0.00,
    "product_name" "text",
    "material" "text",
    "gemstone" "text",
    "certificate_code" "text",
    "size" numeric,
    "image_url" "text",
    CONSTRAINT "order_items_quantity_check" CHECK (("quantity" > 0)),
    CONSTRAINT "order_items_subtotal_positive_check" CHECK (("subtotal" > (0)::numeric)),
    CONSTRAINT "order_items_unit_price_positive_check" CHECK (("unit_price" > (0)::numeric))
);


ALTER TABLE "public"."order_items" OWNER TO "postgres";


ALTER TABLE "public"."order_items" ALTER COLUMN "order_item_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."order_items_order_item_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."orders" (
    "order_id" bigint NOT NULL,
    "discount_id" bigint,
    "cus_name" "text",
    "cus_phone" "text",
    "address" "text",
    "order_date" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "shipping_fee" numeric(15,2) DEFAULT 0.00,
    "discount_amount" numeric(15,2) DEFAULT 0.00,
    "total_amount" numeric(15,2),
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "customer_id" "uuid",
    CONSTRAINT "orders_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'shipped'::"text", 'delivered'::"text", 'cancelled'::"text", 'returned'::"text"])))
);


ALTER TABLE "public"."orders" OWNER TO "postgres";


ALTER TABLE "public"."orders" ALTER COLUMN "order_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."orders_order_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."payments" (
    "payment_id" bigint NOT NULL,
    "order_id" bigint,
    "method" "text" NOT NULL,
    "amount" numeric(15,2) DEFAULT 0.00 NOT NULL,
    "status" "text" DEFAULT 'pending'::"text",
    "paid_at" timestamp with time zone,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT "payments_amount_positive_check" CHECK (("amount" > (0)::numeric)),
    CONSTRAINT "payments_method_check" CHECK (("method" = ANY (ARRAY['credit_card'::"text", 'cod'::"text", 'e_wallet'::"text", 'bank_transfer'::"text"]))),
    CONSTRAINT "payments_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'completed'::"text", 'failed'::"text", 'refunded'::"text"])))
);


ALTER TABLE "public"."payments" OWNER TO "postgres";


ALTER TABLE "public"."payments" ALTER COLUMN "payment_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."payments_payment_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."product_images" (
    "img_id" bigint NOT NULL,
    "pro_id" bigint,
    "variant_id" bigint,
    "image_url" "text",
    "is_primary" boolean DEFAULT false
);


ALTER TABLE "public"."product_images" OWNER TO "postgres";


ALTER TABLE "public"."product_images" ALTER COLUMN "img_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."product_images_img_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."product_variants" (
    "variant_id" bigint NOT NULL,
    "pro_id" bigint,
    "material" "text",
    "gemstone" "text",
    "certificate_code" "text",
    "size" numeric(5,2),
    "price_modifier" numeric(15,2) DEFAULT 0.00,
    "price" numeric(15,2) DEFAULT 0.00,
    "stock_quantity" integer DEFAULT 0 NOT NULL,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "product_variants_price_positive_check" CHECK (("price" > (0)::numeric)),
    CONSTRAINT "product_variants_stock_quantity_nonnegative_check" CHECK (("stock_quantity" >= 0))
);


ALTER TABLE "public"."product_variants" OWNER TO "postgres";


ALTER TABLE "public"."product_variants" ALTER COLUMN "variant_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."product_variants_variant_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."products" (
    "pro_id" bigint NOT NULL,
    "cat_id" bigint,
    "name" "text",
    "description" "text",
    "base_price" numeric(15,2) DEFAULT 0.00,
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."products" OWNER TO "postgres";


ALTER TABLE "public"."products" ALTER COLUMN "pro_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."products_pro_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."suppliers" (
    "sup_id" bigint NOT NULL,
    "name" "text",
    "phone" "text",
    "email" "text",
    "address" "text",
    "is_active" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."suppliers" OWNER TO "postgres";


ALTER TABLE "public"."suppliers" ALTER COLUMN "sup_id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."suppliers_sup_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."users" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "email" "text",
    "password_hash" "text",
    "roles" "text"[] DEFAULT ARRAY['CUSTOMER'::"text"] NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "last_name" "text",
    "first_name" "text",
    "phone" "text",
    CONSTRAINT "users_roles_check" CHECK ((("cardinality"("roles") > 0) AND ("roles" <@ ARRAY['ADMIN'::"text", 'SALES_STAFF'::"text", 'CUSTOMER'::"text", 'WAREHOUSE_STAFF'::"text"])))
);


ALTER TABLE "public"."users" OWNER TO "postgres";


ALTER TABLE ONLY "public"."cart_items"
    ADD CONSTRAINT "cart_items_pkey" PRIMARY KEY ("cart_item_id");



ALTER TABLE ONLY "public"."carts"
    ADD CONSTRAINT "carts_customer_id_key" UNIQUE ("customer_id");



ALTER TABLE ONLY "public"."carts"
    ADD CONSTRAINT "carts_pkey" PRIMARY KEY ("cart_id");



ALTER TABLE ONLY "public"."categories"
    ADD CONSTRAINT "categories_pkey" PRIMARY KEY ("cat_id");



ALTER TABLE ONLY "public"."customer_addresses"
    ADD CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("address_id");



ALTER TABLE ONLY "public"."customers"
    ADD CONSTRAINT "customers_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."discount_by_invoice"
    ADD CONSTRAINT "discount_by_invoice_pkey" PRIMARY KEY ("discount_id");



ALTER TABLE ONLY "public"."discount_by_product"
    ADD CONSTRAINT "discount_by_product_pkey" PRIMARY KEY ("discount_id", "variant_id");



ALTER TABLE ONLY "public"."discount_by_voucher"
    ADD CONSTRAINT "discount_by_voucher_pkey" PRIMARY KEY ("discount_id");



ALTER TABLE ONLY "public"."discounts"
    ADD CONSTRAINT "discounts_code_key" UNIQUE ("code");



ALTER TABLE ONLY "public"."discounts"
    ADD CONSTRAINT "discounts_pkey" PRIMARY KEY ("discount_id");



ALTER TABLE ONLY "public"."employees"
    ADD CONSTRAINT "employees_pkey" PRIMARY KEY ("user_id");



ALTER TABLE ONLY "public"."goods_receipt"
    ADD CONSTRAINT "goods_receipt_pkey" PRIMARY KEY ("gr_id");



ALTER TABLE ONLY "public"."gr_details"
    ADD CONSTRAINT "gr_details_pkey" PRIMARY KEY ("gr_detail_id");



ALTER TABLE ONLY "public"."invoice_detail"
    ADD CONSTRAINT "invoice_detail_pkey" PRIMARY KEY ("invoice_detail_id");



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_pkey" PRIMARY KEY ("invoice_id");



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_pkey" PRIMARY KEY ("order_item_id");



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_pkey" PRIMARY KEY ("order_id");



ALTER TABLE ONLY "public"."payments"
    ADD CONSTRAINT "payments_pkey" PRIMARY KEY ("payment_id");



ALTER TABLE ONLY "public"."product_images"
    ADD CONSTRAINT "product_images_pkey" PRIMARY KEY ("img_id");



ALTER TABLE ONLY "public"."product_variants"
    ADD CONSTRAINT "product_variants_pkey" PRIMARY KEY ("variant_id");



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_pkey" PRIMARY KEY ("pro_id");



ALTER TABLE ONLY "public"."suppliers"
    ADD CONSTRAINT "suppliers_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."suppliers"
    ADD CONSTRAINT "suppliers_pkey" PRIMARY KEY ("sup_id");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_pkey" PRIMARY KEY ("id");



CREATE INDEX "cart_items_cart_id_idx" ON "public"."cart_items" USING "btree" ("cart_id");



CREATE INDEX "customer_addresses_customer_id_idx" ON "public"."customer_addresses" USING "btree" ("customer_id");



CREATE INDEX "goods_receipt_employee_id_idx" ON "public"."goods_receipt" USING "btree" ("employee_id");



CREATE INDEX "gr_details_gr_id_idx" ON "public"."gr_details" USING "btree" ("gr_id");



CREATE INDEX "invoice_detail_invoice_id_idx" ON "public"."invoice_detail" USING "btree" ("invoice_id");



CREATE INDEX "invoice_detail_variant_id_idx" ON "public"."invoice_detail" USING "btree" ("variant_id");



CREATE INDEX "invoices_customer_id_idx" ON "public"."invoices" USING "btree" ("customer_id");



CREATE INDEX "invoices_employee_id_idx" ON "public"."invoices" USING "btree" ("employee_id");



CREATE INDEX "order_items_order_id_idx" ON "public"."order_items" USING "btree" ("order_id");



CREATE INDEX "order_items_variant_id_idx" ON "public"."order_items" USING "btree" ("variant_id");



CREATE INDEX "orders_customer_id_idx" ON "public"."orders" USING "btree" ("customer_id");



CREATE INDEX "payments_order_id_idx" ON "public"."payments" USING "btree" ("order_id");



CREATE INDEX "product_images_pro_id_idx" ON "public"."product_images" USING "btree" ("pro_id");



CREATE INDEX "product_images_variant_id_idx" ON "public"."product_images" USING "btree" ("variant_id");



CREATE INDEX "product_variants_pro_id_idx" ON "public"."product_variants" USING "btree" ("pro_id");



CREATE UNIQUE INDEX "users_email_key" ON "public"."users" USING "btree" ("lower"("email"));



CREATE INDEX "users_roles_gin_idx" ON "public"."users" USING "gin" ("roles");



CREATE OR REPLACE TRIGGER "tr_auto_split_name_users" BEFORE INSERT OR UPDATE OF "first_name" ON "public"."users" FOR EACH ROW EXECUTE FUNCTION "public"."auto_split_vietnamese_name"();



CREATE OR REPLACE TRIGGER "tr_guard_goods_receipt" BEFORE DELETE OR UPDATE ON "public"."goods_receipt" FOR EACH ROW EXECUTE FUNCTION "public"."guard_goods_receipt"();



CREATE OR REPLACE TRIGGER "tr_guard_gr_details" BEFORE DELETE OR UPDATE ON "public"."gr_details" FOR EACH ROW EXECUTE FUNCTION "public"."guard_history_row"();



CREATE OR REPLACE TRIGGER "tr_guard_invoice_detail" BEFORE DELETE OR UPDATE ON "public"."invoice_detail" FOR EACH ROW EXECUTE FUNCTION "public"."guard_history_row"();



CREATE OR REPLACE TRIGGER "tr_guard_invoices" BEFORE DELETE OR UPDATE ON "public"."invoices" FOR EACH ROW EXECUTE FUNCTION "public"."guard_history_row"('customer_id', 'employee_id', 'order_id');



CREATE OR REPLACE TRIGGER "tr_guard_order_item_insert" BEFORE INSERT ON "public"."order_items" FOR EACH ROW EXECUTE FUNCTION "public"."guard_order_item_insert"();



CREATE OR REPLACE TRIGGER "tr_guard_order_items" BEFORE DELETE OR UPDATE ON "public"."order_items" FOR EACH ROW EXECUTE FUNCTION "public"."guard_history_row"();



CREATE OR REPLACE TRIGGER "tr_guard_orders" BEFORE DELETE OR UPDATE ON "public"."orders" FOR EACH ROW EXECUTE FUNCTION "public"."guard_order_row"();



CREATE OR REPLACE TRIGGER "tr_guard_payments" BEFORE DELETE OR UPDATE ON "public"."payments" FOR EACH ROW EXECUTE FUNCTION "public"."guard_payment_row"();



CREATE OR REPLACE TRIGGER "tr_snapshot_invoice_buyer" BEFORE INSERT ON "public"."invoices" FOR EACH ROW EXECUTE FUNCTION "public"."snapshot_invoice_buyer"();



CREATE OR REPLACE TRIGGER "tr_snapshot_invoice_detail" BEFORE INSERT ON "public"."invoice_detail" FOR EACH ROW EXECUTE FUNCTION "public"."snapshot_invoice_detail"();



CREATE OR REPLACE TRIGGER "tr_snapshot_order_item" BEFORE INSERT ON "public"."order_items" FOR EACH ROW EXECUTE FUNCTION "public"."snapshot_order_item"();



CREATE OR REPLACE TRIGGER "update_carts_updated_at" BEFORE UPDATE ON "public"."carts" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_categories_updated_at" BEFORE UPDATE ON "public"."categories" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_customers_updated_at" BEFORE UPDATE ON "public"."customers" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_discounts_updated_at" BEFORE UPDATE ON "public"."discounts" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_employees_updated_at" BEFORE UPDATE ON "public"."employees" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_goods_receipt_updated_at" BEFORE UPDATE ON "public"."goods_receipt" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_orders_updated_at" BEFORE UPDATE ON "public"."orders" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_payments_updated_at" BEFORE UPDATE ON "public"."payments" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_product_variants_updated_at" BEFORE UPDATE ON "public"."product_variants" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_products_updated_at" BEFORE UPDATE ON "public"."products" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_suppliers_updated_at" BEFORE UPDATE ON "public"."suppliers" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_users_updated_at" BEFORE UPDATE ON "public"."users" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



ALTER TABLE ONLY "public"."cart_items"
    ADD CONSTRAINT "cart_items_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "public"."carts"("cart_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."cart_items"
    ADD CONSTRAINT "cart_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("variant_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."carts"
    ADD CONSTRAINT "carts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("user_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."categories"
    ADD CONSTRAINT "categories_parent_cat_id_fkey" FOREIGN KEY ("parent_cat_id") REFERENCES "public"."categories"("cat_id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."customer_addresses"
    ADD CONSTRAINT "customer_addresses_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("user_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."customers"
    ADD CONSTRAINT "customers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."discount_by_invoice"
    ADD CONSTRAINT "discount_by_invoice_discount_id_fkey" FOREIGN KEY ("discount_id") REFERENCES "public"."discounts"("discount_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."discount_by_product"
    ADD CONSTRAINT "discount_by_product_discount_id_fkey" FOREIGN KEY ("discount_id") REFERENCES "public"."discounts"("discount_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."discount_by_product"
    ADD CONSTRAINT "discount_by_product_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("variant_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."discount_by_voucher"
    ADD CONSTRAINT "discount_by_voucher_discount_id_fkey" FOREIGN KEY ("discount_id") REFERENCES "public"."discounts"("discount_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."employees"
    ADD CONSTRAINT "employees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."goods_receipt"
    ADD CONSTRAINT "goods_receipt_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("user_id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."goods_receipt"
    ADD CONSTRAINT "goods_receipt_sup_id_fkey" FOREIGN KEY ("sup_id") REFERENCES "public"."suppliers"("sup_id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."gr_details"
    ADD CONSTRAINT "gr_details_gr_id_fkey" FOREIGN KEY ("gr_id") REFERENCES "public"."goods_receipt"("gr_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."gr_details"
    ADD CONSTRAINT "gr_details_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("variant_id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoice_detail"
    ADD CONSTRAINT "invoice_detail_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("invoice_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."invoice_detail"
    ADD CONSTRAINT "invoice_detail_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("variant_id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("user_id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("user_id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."invoices"
    ADD CONSTRAINT "invoices_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("order_id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("order_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("variant_id") ON DELETE RESTRICT;



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("user_id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_discount_id_fkey" FOREIGN KEY ("discount_id") REFERENCES "public"."discounts"("discount_id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payments"
    ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("order_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."product_images"
    ADD CONSTRAINT "product_images_pro_id_fkey" FOREIGN KEY ("pro_id") REFERENCES "public"."products"("pro_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."product_images"
    ADD CONSTRAINT "product_images_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("variant_id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."product_variants"
    ADD CONSTRAINT "product_variants_pro_id_fkey" FOREIGN KEY ("pro_id") REFERENCES "public"."products"("pro_id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_cat_id_fkey" FOREIGN KEY ("cat_id") REFERENCES "public"."categories"("cat_id") ON DELETE SET NULL;



ALTER TABLE "public"."cart_items" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."carts" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."categories" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."customer_addresses" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."customers" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "deny_all_clients" ON "public"."cart_items" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."carts" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."categories" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."customer_addresses" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."customers" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."discount_by_invoice" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."discount_by_product" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."discount_by_voucher" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."discounts" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."employees" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."goods_receipt" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."gr_details" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."invoice_detail" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."invoices" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."order_items" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."orders" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."payments" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."product_images" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."product_variants" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."products" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."suppliers" TO "authenticated", "anon" USING (false) WITH CHECK (false);



CREATE POLICY "deny_all_clients" ON "public"."users" TO "authenticated", "anon" USING (false) WITH CHECK (false);



ALTER TABLE "public"."discount_by_invoice" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."discount_by_product" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."discount_by_voucher" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."discounts" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."employees" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."goods_receipt" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."gr_details" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."invoice_detail" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."invoices" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."order_items" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."orders" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."payments" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."product_images" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."product_variants" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."products" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."suppliers" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."users" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."app_set_password_hash"("p_user_id" "uuid", "p_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."app_set_password_hash"("p_user_id" "uuid", "p_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."app_set_user_active"("p_user_id" "uuid", "p_active" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."app_set_user_active"("p_user_id" "uuid", "p_active" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."app_set_user_roles"("p_user_id" "uuid", "p_roles" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."app_set_user_roles"("p_user_id" "uuid", "p_roles" "text"[]) TO "service_role";



GRANT ALL ON FUNCTION "public"."auto_split_vietnamese_name"() TO "anon";
GRANT ALL ON FUNCTION "public"."auto_split_vietnamese_name"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."auto_split_vietnamese_name"() TO "service_role";



GRANT ALL ON FUNCTION "public"."guard_goods_receipt"() TO "anon";
GRANT ALL ON FUNCTION "public"."guard_goods_receipt"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."guard_goods_receipt"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_history_row"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_history_row"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_order_item_insert"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_order_item_insert"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_order_row"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_order_row"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."guard_payment_row"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."guard_payment_row"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."snapshot_image_url"("p_variant_id" bigint, "p_pro_id" bigint) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."snapshot_image_url"("p_variant_id" bigint, "p_pro_id" bigint) TO "service_role";



REVOKE ALL ON FUNCTION "public"."snapshot_invoice_buyer"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."snapshot_invoice_buyer"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."snapshot_invoice_detail"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."snapshot_invoice_detail"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."snapshot_order_item"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."snapshot_order_item"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."transition_goods_receipt"("p_gr_id" bigint, "p_target_status" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."transition_goods_receipt"("p_gr_id" bigint, "p_target_status" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "service_role";



GRANT ALL ON TABLE "public"."cart_items" TO "service_role";



GRANT ALL ON SEQUENCE "public"."cart_items_cart_item_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."cart_items_cart_item_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."cart_items_cart_item_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."carts" TO "service_role";



GRANT ALL ON SEQUENCE "public"."carts_cart_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."carts_cart_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."carts_cart_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."categories" TO "service_role";



GRANT ALL ON SEQUENCE "public"."categories_cat_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."categories_cat_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."categories_cat_id_seq" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."customer_addresses" TO "service_role";



GRANT UPDATE("recipient_name") ON TABLE "public"."customer_addresses" TO "service_role";



GRANT UPDATE("phone") ON TABLE "public"."customer_addresses" TO "service_role";



GRANT UPDATE("address_line") ON TABLE "public"."customer_addresses" TO "service_role";



GRANT UPDATE("is_default") ON TABLE "public"."customer_addresses" TO "service_role";



GRANT ALL ON SEQUENCE "public"."customer_addresses_address_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."customer_addresses_address_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."customer_addresses_address_id_seq" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."customers" TO "service_role";



GRANT UPDATE("dob") ON TABLE "public"."customers" TO "service_role";



GRANT ALL ON TABLE "public"."discount_by_invoice" TO "service_role";



GRANT ALL ON TABLE "public"."discount_by_product" TO "service_role";



GRANT ALL ON TABLE "public"."discount_by_voucher" TO "service_role";



GRANT ALL ON TABLE "public"."discounts" TO "service_role";



GRANT ALL ON SEQUENCE "public"."discounts_discount_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."discounts_discount_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."discounts_discount_id_seq" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."employees" TO "service_role";



GRANT UPDATE("address") ON TABLE "public"."employees" TO "service_role";



GRANT ALL ON TABLE "public"."goods_receipt" TO "service_role";



GRANT ALL ON SEQUENCE "public"."goods_receipt_gr_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."goods_receipt_gr_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."goods_receipt_gr_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."gr_details" TO "service_role";



GRANT ALL ON SEQUENCE "public"."gr_details_gr_detail_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."gr_details_gr_detail_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."gr_details_gr_detail_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."invoice_detail" TO "service_role";



GRANT ALL ON SEQUENCE "public"."invoice_detail_invoice_detail_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."invoice_detail_invoice_detail_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."invoice_detail_invoice_detail_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."invoices" TO "service_role";



GRANT ALL ON SEQUENCE "public"."invoices_invoice_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."invoices_invoice_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."invoices_invoice_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."order_items" TO "service_role";



GRANT ALL ON SEQUENCE "public"."order_items_order_item_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."order_items_order_item_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."order_items_order_item_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."orders" TO "service_role";



GRANT ALL ON SEQUENCE "public"."orders_order_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."orders_order_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."orders_order_id_seq" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."payments" TO "service_role";



GRANT UPDATE("status") ON TABLE "public"."payments" TO "service_role";



GRANT UPDATE("paid_at") ON TABLE "public"."payments" TO "service_role";



GRANT ALL ON SEQUENCE "public"."payments_payment_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."payments_payment_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."payments_payment_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."product_images" TO "service_role";



GRANT ALL ON SEQUENCE "public"."product_images_img_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."product_images_img_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."product_images_img_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."product_variants" TO "service_role";



GRANT ALL ON SEQUENCE "public"."product_variants_variant_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."product_variants_variant_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."product_variants_variant_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."products" TO "service_role";



GRANT ALL ON SEQUENCE "public"."products_pro_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."products_pro_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."products_pro_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."suppliers" TO "service_role";



GRANT ALL ON SEQUENCE "public"."suppliers_sup_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."suppliers_sup_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."suppliers_sup_id_seq" TO "service_role";



GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."users" TO "service_role";



GRANT UPDATE("email") ON TABLE "public"."users" TO "service_role";



GRANT UPDATE("last_name") ON TABLE "public"."users" TO "service_role";



GRANT UPDATE("first_name") ON TABLE "public"."users" TO "service_role";



GRANT UPDATE("phone") ON TABLE "public"."users" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";







