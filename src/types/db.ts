// Local domain types mirroring Supabase enums
export type currency_code = "XAF" | "XOF" | "EUR" | "USD" | "CAD" | "GBP" | "CHF";
export type country_code = "CM" | "FR" | "US" | "CA" | "SN" | "CI" | "GB" | "CH";
export type entity_type = "individual" | "company";
export type property_type = "apartment" | "house" | "room" | "commercial";
export type property_status = "occupied" | "vacant" | "seasonal" | "archived";
export type lease_status = "active" | "ended" | "archived";
export type lease_frequency = "monthly" | "weekly" | "nightly";
export type payment_category = "rent" | "deposit" | "fees" | "seasonal" | "other";
export type expense_category = "maintenance" | "taxes" | "insurance" | "utilities" | "cleaning" | "other";
export type receipt_type = "notice" | "receipt";
export type receipt_status = "draft" | "sent" | "paid";
export type app_role = "owner" | "manager" | "accountant" | "viewer";
export type invitation_status = "pending" | "accepted" | "revoked";
