import { useMemo } from "preact/hooks";
import qrcode from "qrcode-generator";

export function CheckoutQr({ url }: { url: string }) {
  const image = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    return qr.createDataURL(5, 20);
  }, [url]);
  return <figure class="checkout-qr">
    <img src={image} alt="QR-Code zur Freischaltung für dieses Gerät" />
    <figcaption>Mit dem Handy scannen. Dein TV ist bei DadoPay schon ausgewählt.</figcaption>
  </figure>;
}
