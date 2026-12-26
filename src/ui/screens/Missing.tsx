import { to } from '../lib/router';

export function Missing({ what = 'page', back = to.home() }: { what?: string; back?: string }) {
  return (
    <section className="empty">
      <h1 tabIndex={-1}>That {what} isn't here</h1>
      <p>It may have been removed, or the link is incomplete. Courses live only in the browser they were added in.</p>
      <a className="btn btn-main" href={back}>Go back</a>
    </section>
  );
}
