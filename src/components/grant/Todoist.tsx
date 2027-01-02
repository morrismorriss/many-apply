import { useStore } from "../../store";
import { type Grant } from "../../lib/model";
import { openExternalSafe } from "./openExternalSafe";

export function Todoist({ g }: { g: Grant }) {
  const createTasks = useStore((s) => s.createPlanningTasks);
  const ids = g.fm.todoist_task_ids;
  return (
    <section>
      <h3>Todoist</h3>
      {ids.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          {g.fm.status === "researching"
            ? "Tasks are created when this moves to Planning (if Todoist is connected in Settings)."
            : "No linked tasks."}
          {g.fm.status === "planning" && g.fm.deadline && (
            <>
              {" "}
              <a href="#" onClick={(e) => { e.preventDefault(); void createTasks(g.folder, true); }}>
                Create tasks now
              </a>
            </>
          )}
        </p>
      ) : (
        <div className="row wrap small">
          {ids.map((id) => (
            <a key={id} href="#" onClick={(e) => { e.preventDefault(); openExternalSafe(`https://app.todoist.com/app/task/${id}`); }}>
              Task {id.slice(-6)}
            </a>
          ))}
        </div>
      )}
    </section>
  );
}
