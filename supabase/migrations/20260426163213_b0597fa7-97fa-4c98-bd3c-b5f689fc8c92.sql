UPDATE public.receipts r
SET amount = l.rent + l.charges
FROM public.leases l, public.properties p
WHERE r.lease_id = l.id
  AND l.property_id = p.id
  AND p.currency <> 'XAF'
  AND r.amount <> (l.rent + l.charges);