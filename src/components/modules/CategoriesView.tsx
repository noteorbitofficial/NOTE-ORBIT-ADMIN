import React, { useEffect, useState } from 'react';
import { Edit3, Plus, Trash2, Upload } from 'lucide-react';
import { adminApi, adminUpload } from '../../utils/api';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  Panel,
  SafeCover,
  Select,
  StatusText,
  Textarea,
  Toggle,
} from '../ui';

interface CategoryRow {
  id: number;
  parentId: number | null;
  name: string;
  slug: string;
  description: string;
  imageUrl: string;
  sortOrder: number;
  isVisible: boolean;
}

export function CategoriesView({
  onToast,
}: {
  onToast: (type: 'success' | 'error', text: string) => void;
}) {
  const [rows, setRows] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CategoryRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    slug: '',
    parentId: '',
    description: '',
    imageUrl: '',
    sortOrder: '0',
    isVisible: true,
  });

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await adminApi<{ categories: CategoryRow[] }>('/categories');
      setRows(res.categories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load categories');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', slug: '', parentId: '', description: '', imageUrl: '', sortOrder: String(rows.length + 1), isVisible: true });
    setModalOpen(true);
  };

  const openEdit = (c: CategoryRow) => {
    setEditing(c);
    setForm({
      name: c.name,
      slug: c.slug,
      parentId: c.parentId ? String(c.parentId) : '',
      description: c.description,
      imageUrl: c.imageUrl,
      sortOrder: String(c.sortOrder),
      isVisible: c.isVisible,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        slug: form.slug.trim() || undefined,
        parentId: form.parentId ? Number(form.parentId) : null,
        description: form.description.trim(),
        imageUrl: form.imageUrl.trim(),
        sortOrder: Number.parseInt(form.sortOrder || '0', 10) || 0,
        isVisible: form.isVisible,
      };
      if (editing) {
        await adminApi(`/categories/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        onToast('success', 'Category updated.');
      } else {
        await adminApi('/categories', { method: 'POST', body: JSON.stringify(payload) });
        onToast('success', 'Category created.');
      }
      setModalOpen(false);
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (file: File) => {
    try {
      const res = await adminUpload(file, 'categories');
      if (res.url) setForm((f) => ({ ...f, imageUrl: res.url! }));
      onToast('success', 'Category image uploaded.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const nameMap = new Map(rows.map((r) => [r.id, r.name]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Category Management"
        description="Organize parent collections, subcategories, storefront visibility, and display ordering."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="w-4 h-4" />
            New Category
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={load} />}

      <Panel>
        {loading ? (
          <LoadingBlock />
        ) : rows.length === 0 ? (
          <EmptyState title="No categories yet" description="Create your first eBook category to organize the storefront." />
        ) : (
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1E293B] text-left text-xs text-[#64748B]">
                  <th className="py-2.5 px-5 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium">Slug</th>
                  <th className="py-2.5 px-3 font-medium">Parent</th>
                  <th className="py-2.5 px-3 font-medium text-right">Order</th>
                  <th className="py-2.5 px-3 font-medium">Visibility</th>
                  <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className="border-b border-[#E2E8F0]/60 dark:border-[#1E293B]/60 last:border-0">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3">
                        <SafeCover src={c.imageUrl} title={c.name} className="w-9 h-9 rounded-lg shrink-0" />
                        <div>
                          <p className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">{c.name}</p>
                          <p className="text-xs text-[#64748B] truncate max-w-[260px]">{c.description}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-[#64748B]">{c.slug}</td>
                    <td className="py-3 px-3 text-xs text-[#475569] dark:text-[#CBD5E1]">
                      {c.parentId ? nameMap.get(c.parentId) ?? '—' : 'Top Level'}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-xs">{c.sortOrder}</td>
                    <td className="py-3 px-3"><StatusText status={c.isVisible ? 'active' : 'draft'} /></td>
                    <td className="py-3 px-5 text-right">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(c)} aria-label={`Edit ${c.name}`}>
                        <Edit3 className="w-3.5 h-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(c)} aria-label={`Delete ${c.name}`}>
                        <Trash2 className="w-3.5 h-3.5 text-red-500" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Modal open={modalOpen} title={editing ? 'Edit Category' : 'New Category'} onClose={() => setModalOpen(false)}>
        <form onSubmit={handleSave} className="space-y-4">
          <Input label="Category Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Slug" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="auto-generated" />
          <Select
            label="Parent Category"
            value={form.parentId}
            onChange={(e) => setForm({ ...form, parentId: e.target.value })}
            options={[
              { value: '', label: 'None (Top Level)' },
              ...rows.filter((r) => r.id !== editing?.id).map((r) => ({ value: String(r.id), label: r.name })),
            ]}
          />
          <Textarea label="Description" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className="space-y-2">
            <Input label="Image URL" value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} />
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] text-xs font-medium cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload Image
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && handleUpload(e.target.files[0])} />
            </label>
          </div>
          <Input label="Sort Order" type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} />
          <Toggle label="Visible on Storefront" checked={form.isVisible} onChange={(v) => setForm({ ...form, isVisible: v })} />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Category</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Category"
        message={`Delete "${deleteTarget?.name}"? Associated eBooks will become uncategorized.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await adminApi(`/categories/${deleteTarget.id}`, { method: 'DELETE' });
            onToast('success', 'Category deleted.');
            setDeleteTarget(null);
            load();
          } catch (err) {
            onToast('error', err instanceof Error ? err.message : 'Delete failed');
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
