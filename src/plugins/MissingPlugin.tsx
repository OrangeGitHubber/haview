import { EmptyState } from '../components/EmptyState';

/** a plugin page saved by a newer haview, or a plugin that was removed */
export default function MissingPlugin() {
  return (
    <EmptyState message="This page comes from a plugin that this version of haview doesn't have." />
  );
}
