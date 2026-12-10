import { ButtonLink } from '../components/Button';
import { EmptyState } from '../components/EmptyState';

export function NotFoundPage() {
  return (
    <EmptyState title="Page not found" heading="h1" action={<ButtonLink to="/">Back to Slate</ButtonLink>}>
      <p>That address is not a page in Parlay Slate.</p>
    </EmptyState>
  );
}
