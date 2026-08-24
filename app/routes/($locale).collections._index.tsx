import {redirect} from 'react-router';
import type {Route} from './+types/($locale).collections._index';

/**
 * `/collections` redirects to the catalog.
 *
 * This used to render its own grid from the custom backend — a test of serving
 * collections over the Admin API. The catalog is the real browsing UI and it
 * reads the Storefront API through `loadCatalogData`, which carries buyer
 * context so B2B pricing applies. Admin has no buyer context, so that path
 * could never be correct for a storefront.
 *
 * The route stays because the header, the empty cart and the empty-orders state
 * all link here.
 */
export async function loader({params}: Route.LoaderArgs) {
  const prefix = params.locale ? `/${params.locale}` : '';
  throw redirect(`${prefix}/collections/all`);
}
