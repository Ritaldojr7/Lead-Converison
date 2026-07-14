-- Lead Conversion Tracking System — initial schema
-- Vertical: Abandoned Cart (GoKwik); additional lead_source values added later

-- Leads table (receives data from Zoho CRM)
CREATE TABLE IF NOT EXISTS leads (
  id BIGSERIAL PRIMARY KEY,
  zoho_lead_id TEXT UNIQUE,
  phone TEXT,
  phone_normalized TEXT,
  email TEXT,
  lead_source TEXT,
  cart_value NUMERIC,
  products TEXT,
  lead_status TEXT,
  agent_status TEXT, -- 'Already Purchased', 'Sold', etc.
  time_frame TEXT, -- 'business_hours' or 'outside_hours'
  converted BOOLEAN DEFAULT FALSE,
  matched_order_id TEXT,
  zoho_created_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ DEFAULT NOW()
);

-- Orders table (receives data from Shopify)
CREATE TABLE IF NOT EXISTS orders (
  id BIGSERIAL PRIMARY KEY,
  shopify_order_id TEXT UNIQUE,
  order_number TEXT,
  phone TEXT,
  phone_normalized TEXT,
  email TEXT,
  total_price NUMERIC,
  line_items JSONB,
  shopify_created_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for fast phone matching
CREATE INDEX IF NOT EXISTS idx_leads_phone ON leads(phone_normalized);
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone_normalized);
CREATE INDEX IF NOT EXISTS idx_leads_source_created ON leads(lead_source, zoho_created_at);
CREATE INDEX IF NOT EXISTS idx_leads_converted_phone ON leads(phone_normalized, converted, zoho_created_at);

-- Phone normalization function
CREATE OR REPLACE FUNCTION normalize_phone(phone TEXT)
RETURNS TEXT AS $$
BEGIN
  IF phone IS NULL OR phone = '' THEN
    RETURN NULL;
  END IF;

  phone := REGEXP_REPLACE(phone, '[^0-9]', '', 'g');

  IF LENGTH(phone) = 12 AND phone LIKE '91%' THEN
    phone := SUBSTRING(phone FROM 3);
  END IF;

  IF LENGTH(phone) = 11 AND phone LIKE '0%' THEN
    phone := SUBSTRING(phone FROM 2);
  END IF;

  RETURN phone;
END;
$$ LANGUAGE plpgsql;

-- Auto-normalize phone on lead insert/update when phone_normalized is empty
CREATE OR REPLACE FUNCTION leads_normalize_phone_trigger()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.phone_normalized IS NULL OR NEW.phone_normalized = '' THEN
    NEW.phone_normalized := normalize_phone(NEW.phone);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_leads_normalize_phone ON leads;
CREATE TRIGGER trg_leads_normalize_phone
  BEFORE INSERT OR UPDATE ON leads
  FOR EACH ROW
  EXECUTE FUNCTION leads_normalize_phone_trigger();

CREATE OR REPLACE FUNCTION orders_normalize_phone_trigger()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.phone_normalized IS NULL OR NEW.phone_normalized = '' THEN
    NEW.phone_normalized := normalize_phone(NEW.phone);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_orders_normalize_phone ON orders;
CREATE TRIGGER trg_orders_normalize_phone
  BEFORE INSERT OR UPDATE ON orders
  FOR EACH ROW
  EXECUTE FUNCTION orders_normalize_phone_trigger();

-- Conversion rate aggregation by time_frame (Abandoned Cart / GoKwik)
CREATE OR REPLACE FUNCTION get_conversion_rates(
  p_source TEXT DEFAULT 'GoKwik',
  p_start_date TIMESTAMPTZ DEFAULT NULL,
  p_end_date TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
  time_frame TEXT,
  total_leads BIGINT,
  converted_leads BIGINT,
  conversion_rate NUMERIC
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    l.time_frame,
    COUNT(*)::BIGINT AS total_leads,
    COUNT(*) FILTER (WHERE l.converted = true)::BIGINT AS converted_leads,
    ROUND(
      (COUNT(*) FILTER (WHERE l.converted = true)::NUMERIC / NULLIF(COUNT(*), 0)) * 100,
      2
    ) AS conversion_rate
  FROM leads l
  WHERE l.lead_source = p_source
    AND (p_start_date IS NULL OR l.zoho_created_at >= p_start_date)
    AND (p_end_date IS NULL OR l.zoho_created_at <= p_end_date)
  GROUP BY l.time_frame
  ORDER BY l.time_frame;
END;
$$ LANGUAGE plpgsql STABLE;
