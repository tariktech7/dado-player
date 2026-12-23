import { useMemo } from "preact/hooks";
import qrcode from "qrcode-generator";
import { fmt, t } from "./i18n";
import { AMAZON_STORE, type AmazonStatus } from "./amazon-store";
import { licenseClient, type LicenseSnapshot } from "./licensing";

export function CheckoutQr({ url }: { url: string }) {
  const image = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    return qr.createDataURL(5, 20);
  }, [url]);
  return <figure class="checkout-qr">
    <img src={image} alt={t("QR-Code zur Freischaltung für dieses Gerät", "QR code to unlock this device")} />
    <figcaption>{t("Mit dem Handy scannen. Dein TV ist bei DadoPay schon ausgewählt.", "Scan with your phone. Your TV is already selected on DadoPay.")}</figcaption>
  </figure>;
}

export function amazonPurchaseStatus(status: AmazonStatus | undefined) {
  switch (status) {
    case "purchasing": return t("Amazon-Kauf wird geöffnet …", "Opening Amazon purchase …");
    case "purchaseFailed": return t("Der Amazon-Kauf wurde nicht abgeschlossen. Bitte versuche es erneut.", "The Amazon purchase did not complete. Please try again.");
    case "pending": return t("Amazon wartet auf die Genehmigung des Kaufs.", "Amazon is waiting for purchase approval.");
    case "restoring": return t("Amazon-Käufe werden gesucht …", "Looking for Amazon purchases …");
    case "restored": return t("Kein aktiver Amazon-Kauf gefunden.", "No active Amazon purchase found.");
    case "verifying": return t("Kauf erhalten. Die Freischaltung wird geprüft …", "Purchase received. Verifying activation …");
    case "received": return t("Kauf erhalten. Die Freischaltung wird automatisch erneut versucht.", "Purchase received. Activation will retry automatically.");
    case "unavailable": return t("Der Amazon Appstore ist gerade nicht erreichbar. Bitte versuche es erneut.", "The Amazon Appstore is unavailable. Please try again.");
    case "rejected": return t("Amazon-Kauf konnte nicht bestätigt werden.", "Amazon purchase could not be verified.");
    case "canceled": return t("Der Amazon-Kauf wurde storniert.", "The Amazon purchase was canceled.");
    default: return "";
  }
}

export function AmazonCheckout({license}: {license: LicenseSnapshot}) {
  if (!AMAZON_STORE) return null;
  const {amazonStatus: status, amazonPrice: price, claims} = license;
  const unlocked = license.allowed && (claims?.kind === "permanent" || claims?.kind === "purchase");
  const message = amazonPurchaseStatus(status);
  const buyDisabled = !price || !license.ready || !license.subject || status === "purchasing" ||
    status === "verifying" || status === "received";
  return <div class="amazon-checkout">
    {message && <p role="status">{message}</p>}
    <div class="license-actions">
      {!unlocked && claims?.kind !== "revoked" && <button class="primary" data-focus-key="amazon-buy"
        disabled={buyDisabled} onClick={() => licenseClient.buyAmazon()}>
        {price ? fmt(t("Bei Amazon kaufen · {price}", "Buy on Amazon · {price}"), {price})
          : t("Amazon-Preis wird geladen", "Getting Amazon price")}
      </button>}
      <button data-focus-key="amazon-restore" disabled={!license.ready || status === "restoring" || status === "purchasing"}
        onClick={() => licenseClient.restoreAmazon()}>{t("Kauf wiederherstellen", "Restore purchase")}</button>
    </div>
  </div>;
}
