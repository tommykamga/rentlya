-- Add 'aid' value to payment_category enum so housing aid (CAF/APL) payments
-- can be tracked explicitly without polluting the 'rent' or 'other' buckets.
ALTER TYPE public.payment_category ADD VALUE IF NOT EXISTS 'aid';