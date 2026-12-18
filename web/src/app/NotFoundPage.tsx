import { ButtonLink } from '../components/Button';
import { StateView } from '../components/StateView';

export function NotFoundPage() {
  return (
    <StateView
      kind="empty"
      title="Page not found"
      heading="h1"
      action={<ButtonLink to="/">Back to Slate</ButtonLink>}
      secondaryAction={
        <ButtonLink to="/runs" variant="ghost">
          Search saved runs
        </ButtonLink>
      }
    >
      <p>That address is not a page in Parlay Slate.</p>
    </StateView>
  );
}
