import { redirect } from "next/navigation";

export default function AdminShopTransactionsRedirect() {
  redirect("/admin/operations?tab=transactions");
}
