import React, { useEffect, useState } from 'react';
import { Eye, Plus, Trash2, Upload, Edit3, CheckCircle2, FileText } from 'lucide-react';
import { adminApi, adminDownloadCsv, adminUpload, formatMoneyClient } from '../../utils/api';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Input,
  LoadingBlock,
  Modal,
  NoticeBox,
  PageHeader,
  Pagination,
  Panel,
  SafeCover,
  SearchBar,
  Select,
  StatusText,
  Textarea,
  Toggle,
} from '../ui';
import { paginate } from '../../utils/api';

interface CategoryRow {
  id: number;
  name: string;
}

interface EbookRow {
  id: number;
  title: string;
  slug: string;
  subtitle: string;
  description: string;
  authorName: string;
  authorBio: string;
  isbn: string;
  categoryId: number | null;
  regularPriceCents: number;
  discountPriceCents: number | null;
  coverUrl: string;
  pdfOriginalName: string;
  pdfSizeBytes: number;
  hasPrivatePdf: boolean;
  sampleExcerpt: string;
  pageCount: number;
  tags: string[];
  status: 'draft' | 'published' | 'archived';
  isFeatured: boolean;
  isBestseller: boolean;
  isAvailable: boolean;
  maxDownloads: number;
  totalSales: number;
  revenueCents: number;
}

const emptyForm = {
  title: '',
  slug: '',
  subtitle: '',
  description: '',
  authorName: '',
  authorBio: '',
  isbn: '',
  categoryId: '',
  regularPrice: '799',
  discountPrice: '',
  coverUrl: '',
  pdfStorageKey: '',
  pdfOriginalName: '',
  pdfSizeBytes: 0,
  sampleExcerpt: '',
  pageCount: '200',
  tags: '',
  status: 'draft' as 'draft' | 'published' | 'archived',
  isFeatured: false,
  isBestseller: false,
  isAvailable: true,
  maxDownloads: '5',
};

export function EbooksView({
  onToast,
}: {
  onToast: (type: 'success' | 'error', text: string) => void;
}) {
  const [books, setBooks] = useState<EbookRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EbookRow | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<EbookRow | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [bRes, cRes] = await Promise.all([
        adminApi<{ ebooks: EbookRow[] }>('/ebooks'),
        adminApi<{ categories: CategoryRow[] }>('/categories'),
      ]);
      setBooks(bRes.ebooks);
      setCategories(cRes.categories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load eBooks');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEdit = (b: EbookRow) => {
    setEditing(b);
    setForm({
      title: b.title,
      slug: b.slug,
      subtitle: b.subtitle,
      description: b.description,
      authorName: b.authorName,
      authorBio: b.authorBio,
      isbn: b.isbn,
      categoryId: b.categoryId ? String(b.categoryId) : '',
      regularPrice: String(b.regularPriceCents / 100),
      discountPrice: b.discountPriceCents !== null ? String(b.discountPriceCents / 100) : '',
      coverUrl: b.coverUrl,
      pdfStorageKey: '',
      pdfOriginalName: b.pdfOriginalName,
      pdfSizeBytes: b.pdfSizeBytes,
      sampleExcerpt: b.sampleExcerpt,
      pageCount: String(b.pageCount),
      tags: (b.tags || []).join(', '),
      status: b.status,
      isFeatured: b.isFeatured,
      isBestseller: b.isBestseller,
      isAvailable: b.isAvailable,
      maxDownloads: String(b.maxDownloads),
    });
    setModalOpen(true);
  };

  const handleCoverUpload = async (file: File) => {
    setUploadingCover(true);
    try {
      const res = await adminUpload(file, 'covers');
      if (res.url) setForm((f) => ({ ...f, coverUrl: res.url! }));
      onToast('success', 'Cover image uploaded.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Cover upload failed');
    } finally {
      setUploadingCover(false);
    }
  };

  const handlePdfUpload = async (file: File) => {
    setUploadingPdf(true);
    try {
      const res = await adminUpload(file, 'ebooks');
      if (res.privateStorageKey) {
        setForm((f) => ({
          ...f,
          pdfStorageKey: res.privateStorageKey!,
          pdfOriginalName: res.media.originalName,
          pdfSizeBytes: res.media.sizeBytes,
        }));
      }
      onToast('success', 'Original PDF stored securely in private storage.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'PDF upload failed');
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.authorName.trim()) {
      onToast('error', 'Title and author name are required.');
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        title: form.title.trim(),
        slug: form.slug.trim() || undefined,
        subtitle: form.subtitle.trim(),
        description: form.description.trim(),
        authorName: form.authorName.trim(),
        authorBio: form.authorBio.trim(),
        isbn: form.isbn.trim(),
        categoryId: form.categoryId ? Number(form.categoryId) : null,
        regularPriceCents: Math.round(Number(form.regularPrice || 0) * 100),
        discountPriceCents: form.discountPrice.trim() ? Math.round(Number(form.discountPrice) * 100) : null,
        coverUrl: form.coverUrl.trim(),
        sampleExcerpt: form.sampleExcerpt.trim(),
        pageCount: Math.max(0, Number.parseInt(form.pageCount || '0', 10) || 0),
        tags: form.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        status: form.status,
        isFeatured: form.isFeatured,
        isBestseller: form.isBestseller,
        isAvailable: form.isAvailable,
        maxDownloads: Math.max(1, Number.parseInt(form.maxDownloads || '5', 10) || 5),
      };
      if (form.pdfStorageKey) {
        payload.pdfStorageKey = form.pdfStorageKey;
        payload.pdfOriginalName = form.pdfOriginalName;
        payload.pdfSizeBytes = form.pdfSizeBytes;
      }

      if (editing) {
        await adminApi(`/ebooks/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        onToast('success', `Updated "${form.title}".`);
      } else {
        await adminApi('/ebooks', { method: 'POST', body: JSON.stringify(payload) });
        onToast('success', `Created "${form.title}".`);
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (b: EbookRow) => {
    const next = b.status === 'published' ? 'draft' : 'published';
    try {
      await adminApi(`/ebooks/${b.id}`, { method: 'PUT', body: JSON.stringify({ status: next }) });
      onToast('success', `${b.title} is now ${next}.`);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to change status');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await adminApi(`/ebooks/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', `Deleted "${deleteTarget.title}".`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const filtered = books.filter((b) => {
    const matchesSearch =
      b.title.toLowerCase().includes(search.toLowerCase()) ||
      b.authorName.toLowerCase().includes(search.toLowerCase()) ||
      b.isbn.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || b.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const paged = paginate(filtered, page, 8);
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="eBook Management"
        description="Manage digital catalog, pricing, cover art, sample excerpts, and private PDF storage."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => adminDownloadCsv('ebooks')}>
              Export CSV
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="w-4 h-4" />
              Add eBook
            </Button>
          </>
        }
      />

      {error && <ErrorBanner message={error} onRetry={load} />}

      <NoticeBox>
        Original PDF manuscripts are stored inside a non-public server directory and delivered exclusively through SHA-256 hashed, time-limited download tokens after verified payment. Public storefront endpoints never expose storage paths.
      </NoticeBox>

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <SearchBar value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search by title, author, or ISBN..." />
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {['all', 'published', 'draft', 'archived'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => { setStatusFilter(st); setPage(1); }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize ${
                  statusFilter === st
                    ? 'bg-white dark:bg-[#111827] text-[#0F172A] dark:text-white shadow-sm'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <LoadingBlock />
        ) : paged.items.length === 0 ? (
          <EmptyState
            title="No eBooks match your filters"
            description="Create a new digital handbook or adjust your search query."
            action={<Button size="sm" onClick={openCreate}>Add First eBook</Button>}
          />
        ) : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2.5 px-5 font-medium">eBook</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium text-right">Price</th>
                  <th className="py-2.5 px-3 font-medium text-right">Sales</th>
                  <th className="py-2.5 px-3 font-medium">PDF Asset</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.items.map((b) => (
                  <tr key={b.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0 hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3">
                        <SafeCover src={b.coverUrl} title={b.title} className="w-9 h-12 rounded shrink-0" />
                        <div className="min-w-0">
                          <p className="font-medium text-[#0F172A] dark:text-[#F8FAFC] truncate max-w-[260px]">{b.title}</p>
                          <p className="text-xs text-[#64748B] truncate">
                            {b.authorName}
                            {b.isFeatured ? ' · Featured' : ''}
                            {b.isBestseller ? ' · Bestseller' : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-xs text-[#475569] dark:text-[#CBD5E1]">
                      {b.categoryId ? catMap.get(b.categoryId) ?? '—' : 'Uncategorized'}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      <div className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                        {formatMoneyClient(b.discountPriceCents ?? b.regularPriceCents)}
                      </div>
                      {b.discountPriceCents !== null && (
                        <div className="text-[11px] line-through text-[#94A3B8]">
                          {formatMoneyClient(b.regularPriceCents)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-xs">
                      <div className="font-medium">{b.totalSales}</div>
                      <div className="text-[#64748B]">{formatMoneyClient(b.revenueCents)}</div>
                    </td>
                    <td className="py-3 px-3 text-xs">
                      {b.hasPrivatePdf ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Protected
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                          <FileText className="w-3.5 h-3.5" />
                          Missing
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <StatusText status={b.status} />
                    </td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button size="sm" variant="ghost" onClick={() => toggleStatus(b)} title={b.status === 'published' ? 'Unpublish' : 'Publish'}>
                          <Eye className="w-3.5 h-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openEdit(b)} aria-label={`Edit ${b.title}`}>
                          <Edit3 className="w-3.5 h-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(b)} aria-label={`Delete ${b.title}`}>
                          <Trash2 className="w-3.5 h-3.5 text-red-500" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={paged.page} totalPages={paged.totalPages} total={paged.total} onChange={setPage} />
      </Panel>

      <Modal open={modalOpen} title={editing ? `Edit "${editing.title}"` : 'Add New eBook'} onClose={() => setModalOpen(false)} wide>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input label="Title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <Input label="Author Name" required value={form.authorName} onChange={(e) => setForm({ ...form, authorName: e.target.value })} />
            <Input label="Slug (optional)" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="auto-generated-from-title" />
            <Input label="ISBN / Reference" value={form.isbn} onChange={(e) => setForm({ ...form, isbn: e.target.value })} />
            <Select
              label="Category"
              value={form.categoryId}
              onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              options={[
                { value: '', label: 'Select category...' },
                ...categories.map((c) => ({ value: String(c.id), label: c.name })),
              ]}
            />
            <Select
              label="Publication Status"
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as 'draft' | 'published' | 'archived' })}
              options={[
                { value: 'draft', label: 'Draft' },
                { value: 'published', label: 'Published' },
                { value: 'archived', label: 'Archived' },
              ]}
            />
            <Input label="Regular Price (₹)" type="number" step="0.01" min="0" required value={form.regularPrice} onChange={(e) => setForm({ ...form, regularPrice: e.target.value })} />
            <Input label="Discounted Price (₹)" type="number" step="0.01" min="0" value={form.discountPrice} onChange={(e) => setForm({ ...form, discountPrice: e.target.value })} placeholder="Optional" />
            <Input label="Page Count" type="number" min="0" value={form.pageCount} onChange={(e) => setForm({ ...form, pageCount: e.target.value })} />
            <Input label="Max Downloads per Order" type="number" min="1" max="100" value={form.maxDownloads} onChange={(e) => setForm({ ...form, maxDownloads: e.target.value })} />
          </div>

          <Input label="Subtitle" value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} />
          <Textarea label="Description" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <Textarea label="Sample Excerpt / Preview Text" rows={2} value={form.sampleExcerpt} onChange={(e) => setForm({ ...form, sampleExcerpt: e.target.value })} />
          <Input label="Tags & Keywords (comma separated)" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="architecture, backend, postgres" />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">Cover Image</label>
              <Input value={form.coverUrl} onChange={(e) => setForm({ ...form, coverUrl: e.target.value })} placeholder="Upload or enter asset URL" />
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {uploadingCover ? 'Uploading...' : 'Upload Cover Image'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && handleCoverUpload(e.target.files[0])}
                />
              </label>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">Original PDF (Private Storage)</label>
              <p className="text-xs text-[#64748B]">
                {form.pdfOriginalName ? `Attached: ${form.pdfOriginalName}` : 'No PDF uploaded yet.'}
              </p>
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {uploadingPdf ? 'Uploading securely...' : 'Upload Original PDF'}
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && handlePdfUpload(e.target.files[0])}
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <Toggle label="Featured" checked={form.isFeatured} onChange={(v) => setForm({ ...form, isFeatured: v })} />
            <Toggle label="Bestseller" checked={form.isBestseller} onChange={(v) => setForm({ ...form, isBestseller: v })} />
            <Toggle label="Available" checked={form.isAvailable} onChange={(v) => setForm({ ...form, isAvailable: v })} />
          </div>

          <div className="flex justify-end gap-2.5 pt-4 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save Changes' : 'Create eBook'}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete eBook"
        message={`Permanently delete "${deleteTarget?.title}"? eBooks linked to historical orders cannot be deleted to preserve invoice integrity.`}
        confirmLabel="Delete eBook"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
