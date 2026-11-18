import { redirect } from "next/navigation";

export default function ShopShippingRedirect() {
  redirect("/admin/shop");
}