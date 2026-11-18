import { cache } from "react";
import { notFound } from "next/navigation";
import { PolicyMarkdown } from "@/components/PolicyMarkdown";
import { api, ApiError } from "@/lib/api-client";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };

const policyFor = cache(async (slug: string) => {
  if (slug.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) notFound();
  try {
    return await api.getPolicy(slug);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
});

export async function generateMetadata({ params }: Props) {
  const policy = await policyFor((await params).slug);
  return pageMetadata(policy.title, `${policy.title} tại Gâu Meo Shop.`, `/chinh-sach/${policy.slug}`);
}

export default async function PolicyPage({ params }: Props) {
  const policy = await policyFor((await params).slug);
  return (
    <article className="mx-auto max-w-3xl rounded-2xl border border-line bg-surface p-5 sm:p-8">
      <h1 className="mb-6 font-display text-3xl text-forest sm:text-4xl">{policy.title}</h1>
      <PolicyMarkdown content={policy.content} />
    </article>
  );
}
