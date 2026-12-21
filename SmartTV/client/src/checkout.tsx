import { useMemo } from "preact/hooks";
import qrcode from "qrcode-generator";
import { t } from "./i18n";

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
