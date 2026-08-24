import type {Route} from './+types/($locale)._index';
import {getSeoMeta, type SeoConfig} from '@shopify/hydrogen';
import {getRootSeo} from '~/lib/seo';
import {HomeHero} from '~/components/home/HomeHero';
import {HomeInfoBar} from '~/components/home/HomeInfoBar';
import {HomeFeaturedProduct} from '~/components/home/HomeFeaturedProduct';
import {getPathPrefix} from '~/lib/i18n';

export const meta: Route.MetaFunction = ({data, matches}) => {
  return getSeoMeta(getRootSeo(matches), data?.seo) ?? [];
};

/**
 * The homepage is static UI (see `app/components/home/`), so the loader only
 * produces SEO. It previously also fetched collections and eight recommended
 * products; nothing rendered either, so both were doing work on every request
 * for output no component read.
 */
export async function loader({context}: Route.LoaderArgs) {
  const pathPrefix = getPathPrefix(context.storefront);

  const seo: SeoConfig = {
    title: 'Chemicals for Research & Development',
    // getSeoMeta strips a trailing slash from `url`, which collapses a bare
    // "/" to an empty canonical/og:url. For the default locale, omit `url`
    // entirely and let root's absolute shop domain serve as the canonical.
    ...(pathPrefix ? {url: pathPrefix} : {}),
  };

  return {seo};
}

export default function Homepage() {
  return (
    <div className="w-full pt-8">
      <HomeHero />
      <HomeInfoBar />
      <HomeFeaturedProduct />
    </div>
  );
}
