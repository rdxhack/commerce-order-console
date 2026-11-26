import { AlertTriangle, Ban, ClipboardList, PackageCheck, PackageOpen, Plus, Truck, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import OrdersTable from '../components/orders/OrdersTable';
import { EmptyState, ErrorAlert, PageHeader, Skeleton } from '../components/ui';
import { useDashboard } from '../hooks/queries';

function StatCard({ label, value, icon: Icon, tone }: { label: string; value: number; icon: LucideIcon; tone: string }) {
  return (
    <div className="card flex items-center gap-4 p-4" data-testid={`stat-${label}`}>
      <span className={`rounded-lg p-2.5 ${tone}`}><Icon size={20} aria-hidden /></span>
      <div><p className="text-sm text-slate-500">{label}</p><p className="text-2xl font-semibold">{value}</p></div>
    </div>
  );
}

export default function Dashboard() {
  const { data, isLoading, error, refetch } = useDashboard();
  return (
    <>
      <PageHeader title="Dashboard" subtitle="Live view of fulfilment and inventory"
        actions={<Link to="/create-order" className="btn-primary"><Plus size={16} aria-hidden /> Create Order</Link>} />
      {error && <ErrorAlert title="Could not load the dashboard" onRetry={() => refetch()}>{error.message}</ErrorAlert>}
      {isLoading && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} />)}</div>}
      {data && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatCard label="Total Orders" value={data.totalOrders} icon={ClipboardList} tone="bg-slate-100 text-slate-700" />
            <StatCard label="Placed" value={data.statusCounts.PLACED} icon={PackageOpen} tone="bg-blue-50 text-blue-600" />
            <StatCard label="Packed" value={data.statusCounts.PACKED} icon={PackageCheck} tone="bg-amber-50 text-amber-600" />
            <StatCard label="Shipped" value={data.statusCounts.SHIPPED} icon={Truck} tone="bg-emerald-50 text-emerald-600" />
            <StatCard label="Cancelled" value={data.statusCounts.CANCELLED} icon={Ban} tone="bg-slate-100 text-slate-500" />
            <StatCard label="Low-Stock Products" value={data.lowStockCount} icon={AlertTriangle} tone="bg-red-50 text-red-600" />
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <section className="card lg:col-span-2" aria-label="Recent orders">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3"><h2 className="font-semibold">Recent orders</h2><Link to="/orders" className="text-sm font-medium text-blue-600 hover:underline">View all</Link></div>
              {data.recentOrders.length ? <OrdersTable orders={data.recentOrders} compact /> : <EmptyState title="No orders yet" hint="Create your first order to see it here." />}
            </section>
            <section className="card" aria-label="Low stock">
              <h2 className="border-b border-slate-200 px-4 py-3 font-semibold">Low stock</h2>
              {data.lowStockProducts.length ? (
                <ul className="divide-y divide-slate-100">
                  {data.lowStockProducts.map((p) => (
                    <li key={p.id} className="flex items-center justify-between px-4 py-3 text-sm"><span>{p.name}<span className="block text-xs text-slate-500">{p.sku}</span></span><span className="font-semibold text-amber-600">{p.stockQuantity} left</span></li>
                  ))}
                </ul>
              ) : <EmptyState title="Stock levels look healthy" />}
              {data.outOfStockCount > 0 && <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">{data.outOfStockCount} product(s) are out of stock.</p>}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
