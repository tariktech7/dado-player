// SQL conditions shared by the licence service and DadoPay.
export const activeAmazonPurchase = subject => `EXISTS (
 SELECT 1 FROM amazon_device_purchases p LEFT JOIN device_links l ON l.subject=p.subject
 WHERE COALESCE(l.primary_subject,p.subject)=${subject}
 AND NOT EXISTS (SELECT 1 FROM amazon_cancellations WHERE license_id=p.license_id))`;
export const googlePurchase = (subject, only='') => `EXISTS (
 SELECT 1 FROM google_device_purchases p LEFT JOIN device_links l ON l.subject=p.subject
 WHERE COALESCE(l.primary_subject,p.subject)=${subject} ${only})`;
export const activeStorePurchase = subject => `(${activeAmazonPurchase(subject)} OR ${googlePurchase(subject)})`;
