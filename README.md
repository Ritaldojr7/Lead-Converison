# Lead Conversion Tracking System

Real-time lead conversion tracking between **Zoho CRM** and **Shopify**.

- **App:** Node.js / Express on **Render**
- **Database:** Supabase PostgreSQL

Current vertical: **Abandoned Cart (GoKwik)** — phone-normalized matching of Zoho leads to Shopify orders.

```
Zoho CRM (Leads) ──webhook──▶ POST /api/zoho-lead    ──▶ leads
Shopify (Orders) ──webhook──▶ POST /api/shopify-order ──▶ orders
                                                      │
                                         match by phone + time
                                                      │
                              GET /api/conversion-rate (CR %)
```

## Conversion rules

A lead is **converted** when:

1. A Shopify order exists with the same **10-digit normalized phone**
2. The order was placed **after** the lead was created (`zoho_created_at < shopify_created_at`)
3. Both “Already Purchased” and “Sold” count once Shopify matching succeeds

| Segment | Business hours (10:00–18:59 IST) | Outside hours (19:00–09:59 IST) |
|---------|----------------------------------|--------------------------------|
| All Abandoned Cart | CR% | CR% |

`CR = (converted leads / total leads) × 100`

## Project structure

```
src/
├── index.ts                      # Express entry
├── routes/
│   ├── zohoLead.ts               # POST /api/zoho-lead
│   ├── shopifyOrder.ts           # POST /api/shopify-order
│   └── conversionRate.ts         # GET /api/conversion-rate
├── services/
│   ├── phoneNormalizer.ts
│   ├── timeFrameClassifier.ts
│   └── matchingService.ts
└── db/
    └── supabase.ts
migrations/
└── 001_initial_schema.sql
render.yaml
```

## Setup

### 1. Database

In **Supabase Dashboard → SQL Editor**, run:

`migrations/001_initial_schema.sql`

### 2. Local development

```bash
cp .env.example .env
# Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY

npm install
npm run dev
```

App listens on `http://localhost:3000` (or `PORT`).

### 3. Deploy to Render

**Option A — Blueprint (`render.yaml`):**

1. Push repo to GitHub
2. Render → New → Blueprint → connect repo
3. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`

**Option B — Manual Web Service:**

1. New → Web Service → connect repo
2. Build: `npm install && npm run build`
3. Start: `npm run start`
4. Add env vars (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`)

After deploy, webhook base URL is your Render service URL, e.g.:

```
https://lead-conversion-tracker.onrender.com
```

## API endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Health check |
| POST | `/api/zoho-lead` | Zoho lead webhook |
| POST | `/api/shopify-order` | Shopify order webhook |
| GET | `/api/conversion-rate` | Conversion stats |

### Conversion rate query params

- `source` — default `GoKwik`
- `start_date` / `end_date` — ISO timestamps; default = current UTC month

```bash
curl "https://YOUR_RENDER_URL/api/conversion-rate"
curl "https://YOUR_RENDER_URL/api/conversion-rate?source=GoKwik&start_date=2026-07-01T00:00:00.000Z&end_date=2026-07-31T23:59:59.999Z"
```

Example response:

```json
{
  "status": "ok",
  "overall": { "total_leads": 120, "converted_leads": 18, "conversion_rate": 15 },
  "by_time_frame": {
    "business_hours": { "total_leads": 70, "converted_leads": 12, "conversion_rate": 17.14 },
    "outside_hours": { "total_leads": 50, "converted_leads": 6, "conversion_rate": 12 }
  }
}
```

## Zoho CRM (Deluge)

Workflow on Lead create/edit → POST JSON:

```deluge
leadId = lead.get("id");
phone = ifnull(lead.get("Phone"), lead.get("Mobile"));
email = lead.get("Email");
cartValue = lead.get("Cart_Value");
leadSource = lead.get("Lead_Source");
leadStatus = lead.get("Lead_Status");
createdTime = lead.get("Created_Time");
agentStatus = lead.get("Agent_Status");
products = lead.get("Products");

payload = Map();
payload.put("id", leadId);
payload.put("Phone", phone);
payload.put("Email", email);
payload.put("Cart_Value", cartValue);
payload.put("Lead_Source", leadSource);
payload.put("Lead_Status", leadStatus);
payload.put("Created_Time", createdTime);
payload.put("Agent_Status", agentStatus);
payload.put("Products", products);

header = Map();
header.put("Content-Type", "application/json");

response = invokeurl
[
  url: "https://YOUR_RENDER_URL/api/zoho-lead"
  type: POST
  parameters: payload.toString()
  headers: header
];
info response;
```

Set `Lead_Source` to `GoKwik` for abandoned-cart leads.

## Shopify webhook

- **Event:** Order creation  
- **Format:** JSON  
- **URL:** `https://YOUR_RENDER_URL/api/shopify-order`

Phone from (first non-empty): `customer.phone` → `billing_address.phone` → `shipping_address.phone`.

## Environment variables

| Variable | Where |
|----------|--------|
| `SUPABASE_URL` | Supabase → Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Settings → API → `service_role` |
| `PORT` | Set by Render automatically |

## Matching edge cases

| Case | Behavior |
|------|----------|
| One phone, many leads | One order marks **all** prior unconverted leads converted |
| Lead updated after conversion | Zoho update **preserves** `converted = true` |
| Duplicate lead/order | Unique on `zoho_lead_id` / `shopify_order_id` |
| Different phone at checkout | No auto-match (agent status remains fallback) |

## Future verticals (not built yet)

Same tables, filtered by `lead_source`: LimeChat, Immediate Calling (IC), Coupon Code Calling.

## Smoke test

```bash
curl -X POST "https://YOUR_RENDER_URL/api/zoho-lead" \
  -H "Content-Type: application/json" \
  -d '{
    "id": "ZL-TEST-001",
    "Phone": "+91 98765 43210",
    "Email": "test@example.com",
    "Cart_Value": 3200,
    "Lead_Source": "GoKwik",
    "Lead_Status": "Open",
    "Created_Time": "2026-07-14T05:30:00Z",
    "Products": "SKU-1"
  }'

curl -X POST "https://YOUR_RENDER_URL/api/shopify-order" \
  -H "Content-Type: application/json" \
  -d '{
    "id": 5001,
    "order_number": 1001,
    "email": "test@example.com",
    "total_price": "3200.00",
    "created_at": "2026-07-14T08:00:00Z",
    "line_items": [],
    "customer": { "phone": "9876543210" }
  }'

curl "https://YOUR_RENDER_URL/api/conversion-rate?source=GoKwik"
```
