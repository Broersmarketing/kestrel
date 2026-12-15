import { useAccountStore } from '../../account';
import { GuestHome } from './GuestHome';
import { MemberHome } from './MemberHome';

/**
 * The home page ('/'): the welcome page for a visitor, the personal start page for someone who
 * is signed in. While the account service has not answered yet, the browser's memory of the last
 * visit decides (see accountStore), so neither version flashes by on the way to the other.
 */
export function HomePage() {
  const status = useAccountStore((state) => state.status);
  const expected = useAccountStore((state) => state.expectedName);
  return status === 'signedIn' || (status === 'checking' && expected !== null) ? <MemberHome /> : <GuestHome />;
}
