import CategoryPage, { generateMetadata as categoryMetadata } from "@/components/CategoryPage";
export const revalidate = 60;
export function generateStaticParams() { return []; }
type Props = { params: Promise<{category_slug: string}> };
export function generateMetadata({params}: Props) { return categoryMetadata({params, searchParams: Promise.resolve({})}); }
export default function Page({params}: Props) { return CategoryPage({params, searchParams: Promise.resolve({})}); }
