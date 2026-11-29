"use client";

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import '../../../styles/admin.css';

export default function IndexingAdmin() {
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState('all');

    const fetchStatus = async () => {
        try {
            const res = await fetch('/api/indexing/bulk');
            const data = await res.json();
            if (data.success) setStats(data);
        } catch (e) {
            console.error(e);
        }
        setLoading(false);
    };

    useEffect(() => {
        fetchStatus();
    }, []);

    const filteredItems = (stats?.items || []).filter((it) => {
        if (filter === 'all') return true;
        return it.status === filter;
    });

    const statusColors = {
        submitted: '#22c55e',
        failed: '#ef4444',
        pending: '#94a3b8',
    };

    // The API uses 'pending' for a page with no submission on record.
    const statusLabel = (status) => (status === 'pending' ? 'Not submitted' : status);

    const fmtDate = (d) => (d ? new Date(d).toLocaleString('en-GB') : '—');

    return (
        <div className="admin-dashboard">
            <div className="admin-main">
                <header className="admin-header">
                    <div className="admin-header-left">
                        <h1>Google Indexing</h1>
                        <p>Submission is off. This page shows past submissions only.</p>
                    </div>
                    <div className="admin-header-actions">
                        <Link prefetch={false} href="/admin/areas" className="btn btn-secondary">← Back to Areas</Link>
                    </div>
                </header>

                {loading ? (
                    <div className="loading">
                        <div className="loading-spinner"></div>
                        <p>Loading indexing status...</p>
                    </div>
                ) : !stats ? (
                    <div className="empty-state">
                        <p>Failed to load indexing status.</p>
                    </div>
                ) : (
                    <>
                        <div className="stats-row">
                            <div className="stat-card">
                                <h3>{stats.total}</h3>
                                <p>Total URLs</p>
                            </div>
                            <div className="stat-card" style={{ borderLeft: `4px solid ${statusColors.submitted}` }}>
                                <h3 style={{ color: statusColors.submitted }}>{stats.submitted}</h3>
                                <p>Submitted</p>
                            </div>
                            <div className="stat-card" style={{ borderLeft: `4px solid ${statusColors.failed}` }}>
                                <h3 style={{ color: statusColors.failed }}>{stats.failed}</h3>
                                <p>Failed</p>
                            </div>
                            <div className="stat-card" style={{ borderLeft: `4px solid ${statusColors.pending}` }}>
                                <h3 style={{ color: statusColors.pending }}>{stats.pending}</h3>
                                <p>Not submitted</p>
                            </div>
                        </div>

                        <div style={{
                            background: '#fef3c7',
                            border: '1px solid #fbbf24',
                            borderRadius: 8,
                            padding: 14,
                            margin: '18px 0',
                            fontSize: '0.9rem',
                            color: '#78350f',
                        }}>
                            <strong>Submission is off.</strong> Google only allows its Indexing API for job posting and
                            livestream pages, so this site no longer sends pages to it. Google finds them through the
                            sitemap and normal links. &quot;Submitted&quot; below means a page was sent in the past,
                            not that Google has indexed it.
                        </div>

                        <div className="admin-controls" style={{ gap: 12, flexWrap: 'wrap' }}>
                            <button
                                className="btn btn-secondary"
                                onClick={fetchStatus}
                            >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><RefreshCw size={14} />Refresh</span>
                            </button>
                        </div>

                        <div className="stats-bar" style={{ marginTop: 24 }}>
                            <span>Showing <strong>{filteredItems.length}</strong> of <strong>{stats.total}</strong> URLs</span>
                            <div style={{ display: 'flex', gap: 6 }}>
                                {['all', 'pending', 'submitted', 'failed'].map((f) => (
                                    <button
                                        key={f}
                                        onClick={() => setFilter(f)}
                                        className={`view-toggle-btn ${filter === f ? 'active' : ''}`}
                                        style={{ textTransform: 'capitalize' }}
                                    >
                                        {statusLabel(f)}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <table className="areas-table" style={{ marginTop: 12 }}>
                            <thead>
                                <tr>
                                    <th>URL</th>
                                    <th>Status</th>
                                    <th>Submitted</th>
                                    <th>Last Attempt</th>
                                    <th>Attempts</th>
                                    <th>Error</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredItems.slice(0, 500).map((it) => (
                                    <tr key={it.url}>
                                        <td style={{ fontSize: '0.85rem' }}>
                                            <a href={it.url} target="_blank" rel="noopener noreferrer">
                                                {it.url.replace(/^https?:\/\/[^/]+/, '')}
                                            </a>
                                        </td>
                                        <td>
                                            <span style={{
                                                display: 'inline-block',
                                                padding: '2px 10px',
                                                borderRadius: 12,
                                                fontSize: '0.75rem',
                                                fontWeight: 600,
                                                background: statusColors[it.status] + '22',
                                                color: statusColors[it.status],
                                                textTransform: 'capitalize',
                                            }}>
                                                {statusLabel(it.status)}
                                            </span>
                                        </td>
                                        <td style={{ fontSize: '0.8rem', color: '#666' }}>{fmtDate(it.submitted_at)}</td>
                                        <td style={{ fontSize: '0.8rem', color: '#666' }}>{fmtDate(it.last_attempt_at)}</td>
                                        <td style={{ fontSize: '0.85rem' }}>{it.attempts || 0}</td>
                                        <td style={{ fontSize: '0.8rem', color: '#ef4444', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                            {it.error || '—'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        {filteredItems.length > 500 && (
                            <p style={{ textAlign: 'center', color: '#666', padding: 12 }}>
                                Showing first 500 — filter to narrow down.
                            </p>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
