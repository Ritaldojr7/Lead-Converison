import "dotenv/config";
import express from "express";
import conversionRateRouter from "./routes/conversionRate";
import shopifyOrderRouter from "./routes/shopifyOrder";
import zohoLeadRouter from "./routes/zohoLead";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "lead-conversion-tracker" });
});

app.use("/api/zoho-lead", zohoLeadRouter);
app.use("/api/shopify-order", shopifyOrderRouter);
app.use("/api/conversion-rate", conversionRateRouter);

app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.listen(PORT, () => {
  console.log(`Lead conversion tracker listening on port ${PORT}`);
});

export default app;
