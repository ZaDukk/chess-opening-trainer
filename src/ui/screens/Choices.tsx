import { useState } from 'react';
import { updateCourse } from '../../db';
import type { Course } from '../../domain/types';
import { Failed, Loading, Notice, PageHead } from '../components/bits';
import { Decisions } from '../components/Decisions';
import { useCourseData } from '../lib/courseData';
import { to } from '../lib/router';
import { asError } from '../lib/useAsync';
import { Missing } from './Missing';

export function ChoicesPage({ id }: { id: string }) {
  const { data, error, loading, reload } = useCourseData(id);
  const [edited, setEdited] = useState<Course>();
  const [failed, setFailed] = useState<Error>();
  if (loading) return <Loading what="the course" />;
  if (error) return <Failed error={error} retry={reload} />;
  if (!data) return <Missing what="course" />;
  const course = edited ?? data.course;
  return (
    <div className="review-page">
      <PageHead back={to.course(id)} backLabel={course.title} title="Moves to learn">
        <p className="muted">Changes save as you make them. Moves you already know keep their progress.</p>
      </PageHead>
      {failed && <Notice tone="bad" title="That change wasn't saved."><p>{failed.message}</p></Notice>}
      <Decisions
        course={course}
        onChange={(choices) => {
          const changed = Object.fromEntries(Object.entries(choices).filter(([key, moves]) => course.choices[key] !== moves));
          setEdited({ ...course, choices });
          setFailed(undefined);
          updateCourse(id, (latest) => ({ ...latest, choices: { ...latest.choices, ...changed } })).catch((e) => setFailed(asError(e)));
        }}
      />
    </div>
  );
}
