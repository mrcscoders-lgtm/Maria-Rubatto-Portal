import { useMemo, useState, type FormEvent } from 'react';
import { AlertCircle, Calendar, Megaphone, Pin, Plus, Trash2 } from 'lucide-react';
import type {
  AnnouncementCategory,
  PortalUser,
  SchoolAnnouncement,
} from '../types/portal';
import { parseJsonSafe } from '../utils/api';

interface AnnouncementsWidgetProps {
  token: string;
  currentUser: PortalUser;
  announcements: SchoolAnnouncement[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

type AnnouncementFilter = 'all' | 'events' | 'notices';

function formatDisplayDate(isoOrDate: string): string {
  const dateOnlyMatch = /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate);
  const date = dateOnlyMatch ? new Date(`${isoOrDate}T00:00:00`) : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) {
    return isoOrDate;
  }
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getCategoryAccent(category: AnnouncementCategory): string {
  switch (category) {
    case 'Urgent':
      return 'text-red-800 font-bold';
    case 'Event':
      return 'text-[#a87b10] font-bold';
    case 'Academic':
      return 'text-[#1d3557] font-bold';
    default:
      return 'text-[#4a5568] font-bold';
  }
}

export function AnnouncementsWidget({
  token,
  currentUser,
  announcements,
  loading,
  onRefresh,
}: AnnouncementsWidgetProps) {
  const [filter, setFilter] = useState<AnnouncementFilter>('all');
  const [composerOpen, setComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<AnnouncementCategory>('Notice');
  const [eventDate, setEventDate] = useState('');
  const [summary, setSummary] = useState('');
  const [pinned, setPinned] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const canPost = currentUser.role === 'teacher' || currentUser.role === 'admin';

  const upcomingCount = useMemo(
    () => announcements.filter((item) => item.category === 'Event' || Boolean(item.eventDate)).length,
    [announcements]
  );

  const filteredAnnouncements = useMemo(() => {
    if (filter === 'events') {
      return announcements.filter(
        (item) => item.category === 'Event' || Boolean(item.eventDate)
      );
    }
    if (filter === 'notices') {
      return announcements.filter(
        (item) => item.category !== 'Event' && !item.eventDate
      );
    }
    return announcements;
  }, [announcements, filter]);

  async function handlePublish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/announcements', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          category,
          eventDate: eventDate.trim() || undefined,
          summary: summary.trim(),
          pinned,
        }),
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to publish announcement.');
      }

      setTitle('');
      setCategory('Notice');
      setEventDate('');
      setSummary('');
      setPinned(false);
      setComposerOpen(false);
      await onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to publish announcement.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(announcementId: string) {
    setActionError(null);
    setDeletingId(announcementId);
    try {
      const response = await fetch(`/api/announcements/${announcementId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafe(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to remove announcement.');
      }
      await onRefresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to remove announcement.'
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section
      aria-labelledby="announcements-widget-heading"
      className="bg-white border border-[#e4e7eb] rounded-[10px]"
    >
      <div className="px-5 py-4 border-b border-[#edf0f3] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Megaphone
            className="w-5 h-5 text-[#a87b10] mt-1 shrink-0"
            aria-hidden="true"
          />
          <div>
            <h2
              id="announcements-widget-heading"
              className="m-0 font-serif-heritage text-[#152a46] text-[22px] font-medium leading-tight"
            >
              School Announcements &amp; Upcoming Events
            </h2>
            <p className="m-0 mt-1 text-[13px] text-[#7a8391] tabular-nums">
              {announcements.length} updates
              <span className="mx-1.5" aria-hidden="true">
                &middot;
              </span>
              {upcomingCount} scheduled events
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="tablist"
            aria-label="Filter announcements"
            className="flex items-center gap-1 p-1 bg-[#f7f8fa] border border-[#edf0f3] rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 text-[12px] font-bold rounded-md border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                filter === 'all'
                  ? 'bg-white text-[#152a46] shadow-xs'
                  : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
              }`}
            >
              All
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'events'}
              onClick={() => setFilter('events')}
              className={`px-3 py-1.5 text-[12px] font-bold rounded-md border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                filter === 'events'
                  ? 'bg-white text-[#152a46] shadow-xs'
                  : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
              }`}
            >
              Upcoming Events
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'notices'}
              onClick={() => setFilter('notices')}
              className={`px-3 py-1.5 text-[12px] font-bold rounded-md border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                filter === 'notices'
                  ? 'bg-white text-[#152a46] shadow-xs'
                  : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
              }`}
            >
              Notices
            </button>
          </div>

          {canPost && (
            <button
              type="button"
              onClick={() => {
                setActionError(null);
                setComposerOpen((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{composerOpen ? 'Close form' : 'Post update'}</span>
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="mx-5 mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {canPost && composerOpen && (
        <form
          onSubmit={handlePublish}
          className="px-5 py-5 border-b border-[#edf0f3] bg-[#f7f8fa]/60"
        >
          <div className="grid grid-cols-1 min-[851px]:grid-cols-3 gap-4 mb-4">
            <div className="min-[851px]:col-span-2">
              <label
                htmlFor="announcementTitle"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Headline
              </label>
              <input
                id="announcementTitle"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                minLength={3}
                maxLength={120}
                placeholder="e.g. Science Fair Project Presentations"
                required
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3.5 bg-white text-[#243044] text-[14px] placeholder:text-[#adb5c0] outline-none focus:border-[#a87b10]"
              />
            </div>

            <div>
              <label
                htmlFor="announcementCategory"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Category
              </label>
              <select
                id="announcementCategory"
                value={category}
                onChange={(e) => setCategory(e.target.value as AnnouncementCategory)}
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3 bg-white text-[#243044] text-[14px] outline-none focus:border-[#a87b10]"
              >
                <option value="Notice">Notice</option>
                <option value="Event">Event</option>
                <option value="Academic">Academic</option>
                <option value="Urgent">Urgent</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 min-[851px]:grid-cols-3 gap-4 mb-4">
            <div className="min-[851px]:col-span-2">
              <label
                htmlFor="announcementSummary"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Details
              </label>
              <textarea
                id="announcementSummary"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                minLength={5}
                maxLength={600}
                rows={2}
                placeholder="Share times, location, or instructions for students and faculty."
                required
                className="w-full border border-[#dce1e7] rounded-lg px-3.5 py-2.5 bg-white text-[#243044] text-[14px] placeholder:text-[#adb5c0] outline-none focus:border-[#a87b10] resize-y"
              />
            </div>

            <div className="flex flex-col justify-between gap-3">
              <div>
                <label
                  htmlFor="announcementEventDate"
                  className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
                >
                  Event date (optional)
                </label>
                <input
                  id="announcementEventDate"
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3 bg-white text-[#243044] text-[14px] tabular-nums outline-none focus:border-[#a87b10]"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-[13px] text-[#243044] cursor-pointer">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  className="w-4 h-4 accent-[#1d3557]"
                />
                <span>Pin to top of announcements</span>
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="px-4 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer hover:bg-[#f7f8fa] whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-[7px] border-0 bg-[#152a46] hover:bg-[#1d3557] text-white text-[13px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
            >
              {submitting ? 'Publishing...' : 'Publish announcement'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="divide-y divide-[#edf0f3]">
          {[0, 1, 2].map((skeleton) => (
            <div key={skeleton} className="px-5 py-4 space-y-2">
              <div className="h-3.5 w-40 rounded bg-[#edf0f3]" />
              <div className="h-4 w-72 rounded bg-[#edf0f3]" />
              <div className="h-3.5 w-full max-w-[540px] rounded bg-[#f3f5f7]" />
            </div>
          ))}
        </div>
      ) : filteredAnnouncements.length === 0 ? (
        <div className="px-5 py-8 text-center">
          <p className="m-0 mb-3 text-[14px] text-[#7a8391]">
            {announcements.length === 0
              ? 'No school announcements have been posted yet.'
              : 'No items match the selected filter.'}
          </p>
          {filter !== 'all' && (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="px-4 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer hover:bg-[#f7f8fa] whitespace-nowrap shrink-0"
            >
              Show all updates
            </button>
          )}
        </div>
      ) : (
        <ul className="m-0 p-0 list-none divide-y divide-[#edf0f3]">
          {filteredAnnouncements.map((item) => {
            const canDelete =
              currentUser.role === 'admin' ||
              (currentUser.role === 'teacher' && item.authorId === currentUser.id);
            return (
              <li
                key={item.id}
                className="px-5 py-4 flex flex-col min-[851px]:flex-row min-[851px]:items-start justify-between gap-4 hover:bg-[#f7f8fa]/50 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#7a8391] mb-1">
                    <span className={getCategoryAccent(item.category)}>
                      {item.category}
                    </span>
                    {item.pinned && (
                      <>
                        <span aria-hidden="true">&middot;</span>
                        <span className="inline-flex items-center gap-1 text-[#152a46] font-bold">
                          <Pin className="w-3 h-3" aria-hidden="true" />
                          <span>Pinned</span>
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">&middot;</span>
                    <span>{item.authorName}</span>
                    <span aria-hidden="true">&middot;</span>
                    <span className="tabular-nums">
                      Posted {formatDisplayDate(item.publishedAt)}
                    </span>
                  </div>

                  <h3 className="m-0 mb-1 text-[#152a46] text-[16px] font-bold leading-snug">
                    {item.title}
                  </h3>
                  <p className="m-0 text-[#243044] text-[14px] leading-relaxed max-w-[75ch]">
                    {item.summary}
                  </p>
                </div>

                <div className="flex items-center justify-between min-[851px]:justify-end gap-3 shrink-0">
                  {item.eventDate && (
                    <div className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[#152a46] tabular-nums whitespace-nowrap">
                      <Calendar
                        className="w-4 h-4 text-[#a87b10] shrink-0"
                        aria-hidden="true"
                      />
                      <span>{formatDisplayDate(item.eventDate)}</span>
                    </div>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      disabled={deletingId === item.id}
                      aria-label={`Remove announcement ${item.title}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[7px] bg-white border border-[#dce1e7] text-[#7a8391] hover:text-red-700 hover:border-red-200 text-[12px] font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{deletingId === item.id ? 'Removing...' : 'Remove'}</span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
