import { en } from '@jeeker/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { LoadingState, EmptyState, RequestState, requestFailure } from './ScreenState';
import {
  ApiError,
  listAdminCategories,
  newIdempotencyKey,
  saveAdminCategory,
  saveAdminRequirement,
} from '../../../packages/api-client/src';
import {
  CATEGORY_NAME_MAX_LENGTH,
  CATEGORY_NAME_MIN_LENGTH,
  REQUIREMENT_NAME_MAX_LENGTH,
  type AdminCategory,
  type AdminCategoryRequirement,
} from '../../../packages/shared/src';

const t = en.admin;
const c = t.categories;

type Options = { baseUrl: string; getToken: () => string };
type Exit = (message?: string) => void;

/** Maps a failure to staff-facing text, or leaves the console when the session ended. */
function failureText(failure: unknown, onExit: Exit, fallback: string) {
  if (!(failure instanceof ApiError)) return fallback;
  if (failure.status === 401) onExit(t.expired);
  if (failure.status === 403) return c.forbidden;
  if (failure.status === 404) return c.notFound;
  if (failure.status === 409 && failure.code === 'name_taken') return c.nameTaken;
  return requestFailure(failure, fallback);
}

const lengthOk = (name: string, max: number) => {
  const length = [...name.trim()].length;
  return length >= CATEGORY_NAME_MIN_LENGTH && length <= max;
};

/** One save form. The same key retries the same save; any edit makes it a different request. */
function useSave(onExit: Exit) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const key = useRef(newIdempotencyKey());
  return {
    busy, error, setError,
    changed: () => { key.current = newIdempotencyKey(); },
    async run<T>(work: (key: string) => Promise<T>): Promise<T | undefined> {
      setBusy(true);
      setError(undefined);
      try {
        const result = await work(key.current);
        key.current = newIdempotencyKey();
        return result;
      } catch (failure) {
        setError(failureText(failure, onExit, c.saveError));
      } finally {
        setBusy(false);
      }
    },
  };
}

function CategoryForm({ options, category, onSaved, onCancel, onExit }: {
  options: Options; category?: AdminCategory; onSaved: (id: string) => void; onCancel: () => void; onExit: Exit;
}) {
  const [name, setName] = useState(category?.name ?? '');
  const [needsReview, setNeedsReview] = useState(category?.needsReview ?? false);
  const [isActive, setIsActive] = useState(category?.isActive ?? true);
  const save = useSave(onExit);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (save.busy) return;
    if (!lengthOk(name, CATEGORY_NAME_MAX_LENGTH)) return save.setError(c.nameInvalid);
    const result = await save.run((key) =>
      saveAdminCategory(options, category?.id ?? null, { name: name.trim(), needsReview, isActive }, key));
    if (result) onSaved(result.category.id);
  }

  return (
    <form className="console-panel" onSubmit={(event) => void submit(event)}>
      <label>
        {c.nameLabel}
        <input maxLength={CATEGORY_NAME_MAX_LENGTH} value={name} onChange={(event) => {
          save.changed();
          setName(event.target.value);
        }} />
        <small>{c.nameHint}</small>
      </label>
      <label>
        <input type="checkbox" checked={needsReview} onChange={(event) => {
          save.changed();
          setNeedsReview(event.target.checked);
        }} />
        {c.needsReviewLabel}
      </label>
      <label>
        <input type="checkbox" checked={isActive} onChange={(event) => {
          save.changed();
          setIsActive(event.target.checked);
        }} />
        {c.activeLabel}
      </label>
      {save.error && <p role="alert">{save.error}</p>}
      {save.busy && <LoadingState label={c.saving} />}
      <div className="console-actions">
        <button className="console-primary" disabled={save.busy} type="submit">{save.error ? t.retry : c.save}</button>
        <button disabled={save.busy} type="button" onClick={onCancel}>{c.cancel}</button>
      </div>
    </form>
  );
}

function RequirementForm({ options, categoryId, requirement, onSaved, onCancel, onExit }: {
  options: Options; categoryId: string; requirement?: AdminCategoryRequirement;
  onSaved: () => void; onCancel?: () => void; onExit: Exit;
}) {
  const [name, setName] = useState(requirement?.name ?? '');
  const save = useSave(onExit);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (save.busy) return;
    if (!lengthOk(name, REQUIREMENT_NAME_MAX_LENGTH)) return save.setError(c.nameInvalid);
    const result = await save.run((key) =>
      saveAdminRequirement(options, categoryId, requirement?.id ?? null, { name: name.trim(), isActive: requirement?.isActive ?? true }, key));
    if (!result) return;
    if (!requirement) setName('');
    onSaved();
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <label>
        {c.requirementLabel}
        <input maxLength={REQUIREMENT_NAME_MAX_LENGTH} value={name} onChange={(event) => {
          save.changed();
          setName(event.target.value);
        }} />
        <small>{c.requirementHint}</small>
      </label>
      {save.error && <p role="alert">{save.error}</p>}
      <div className="console-actions">
        <button className="console-primary" disabled={save.busy} type="submit">
          {save.busy ? c.saving : save.error ? t.retry : requirement ? c.save : c.addRequirement}
        </button>
        {onCancel && <button disabled={save.busy} type="button" onClick={onCancel}>{c.cancel}</button>}
      </div>
    </form>
  );
}

function Requirement({ options, categoryId, requirement, onSaved, onExit }: {
  options: Options; categoryId: string; requirement: AdminCategoryRequirement; onSaved: () => void; onExit: Exit;
}) {
  const [editing, setEditing] = useState(false);
  const save = useSave(onExit);
  if (editing) {
    return (
      <li className="console-panel">
        <RequirementForm options={options} categoryId={categoryId} requirement={requirement}
          onExit={onExit} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); onSaved(); }} />
      </li>
    );
  }
  return (
    <li className="console-panel">
      <div className="console-row">
        <span>{requirement.name}{!requirement.isActive && ` · ${c.requirementInactive}`}</span>
        <span className="console-actions">
          <button type="button" onClick={() => setEditing(true)}>{c.editRequirement.replace('{name}', () => requirement.name)}</button>
          <button disabled={save.busy} type="button" onClick={() => void save.run((key) =>
            saveAdminRequirement(options, categoryId, requirement.id, { name: requirement.name, isActive: !requirement.isActive }, key),
          ).then((result) => result && onSaved())}>
            {(requirement.isActive ? c.deactivate : c.reactivate).replace('{name}', () => requirement.name)}
          </button>
        </span>
      </div>
      {save.error && <p role="alert">{save.error}</p>}
    </li>
  );
}

/** A-08: categories and what each one requires. Super admin only. */
export function Categories({ options, onBack, onExit }: { options: Options; onBack: () => void; onExit: Exit }) {
  const [items, setItems] = useState<AdminCategory[]>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [retry, setRetry] = useState(0);
  // A category id, 'new', or nothing for the list.
  const [editing, setEditing] = useState<string>();

  useEffect(() => {
    let active = true;
    void listAdminCategories(options).then((result) => {
      if (active) setItems(result.categories);
    }).catch((failure: unknown) => {
      if (active) {
        setError(failure instanceof ApiError ? failure : { message: c.error });
      if (failure instanceof ApiError && failure.status === 401) onExit(t.expired);
      }
    });
    return () => { active = false; };
  }, [options, retry, onExit]);

  const reload = () => setRetry((count) => count + 1);
  const selected = editing === undefined || editing === 'new' ? undefined : items?.find(({ id }) => id === editing);

  if (items && editing !== undefined && (editing === 'new' || selected)) {
    return (
      <section className="console-overview" aria-labelledby="category-title">
        <h1 id="category-title">{selected?.name ?? c.add}</h1>
        <button type="button" onClick={() => setEditing(undefined)}>{c.title}</button>
        <CategoryForm key={selected?.id ?? 'new'} options={options} category={selected} onExit={onExit}
          onCancel={() => setEditing(undefined)}
          onSaved={(id) => { reload(); setEditing(id); }} />
        {selected && (
          <>
            <h2>{c.requirementsTitle}</h2>
            {selected.requirements.length === 0 && <EmptyState message={c.requirementsEmpty} />}
            <ul className="console-list">
              {selected.requirements.map((requirement) => (
                <Requirement key={requirement.id} options={options} categoryId={selected.id}
                  requirement={requirement} onExit={onExit} onSaved={reload} />
              ))}
            </ul>
            <div className="console-panel">
              <RequirementForm options={options} categoryId={selected.id} onExit={onExit} onSaved={reload} />
            </div>
          </>
        )}
      </section>
    );
  }
  return (
    <section className="console-overview" aria-labelledby="categories-title">
      <h1 id="categories-title">{c.title}</h1>
      <button type="button" onClick={onBack}>{c.back}</button>
      {items ? (
        <>
          <button className="console-primary" type="button" onClick={() => setEditing('new')}>{c.add}</button>
          {items.length === 0 ? <EmptyState message={c.empty} /> : (
            <ul className="console-list">
              {items.map((item) => (
                <li className="console-panel console-row" key={item.id}>
                  <span>
                    {item.name}
                    {item.needsReview && ` · ${c.needsReview}`}
                    {!item.isActive && ` · ${c.inactive}`}
                  </span>
                  <button type="button" onClick={() => setEditing(item.id)}>{c.edit.replace('{name}', () => item.name)}</button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : <RequestState error={error} loading={c.loading} onExit={onBack} exitLabel={c.back}
        retry={() => { setError(undefined); setRetry((count) => count + 1); }} />}
    </section>
  );
}
