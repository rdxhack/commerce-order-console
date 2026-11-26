import { Link } from 'react-router-dom';
import type { OrderSummary } from '../../types';
import { formatDateTime, formatMoney } from '../../utils/format';
import { StatusBadge } from '../ui';

/** `compact` drops the Created At column so the table fits narrower cards (e.g. the dashboard). */
export default function OrdersTable({ orders, compact = false }: { orders: OrderSummary[]; compact?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-3">Order Reference</th>
            <th scope="col" className="px-4 py-3">Customer</th>
            {!compact && <th scope="col" className="px-4 py-3">Created At</th>}
            <th scope="col" className="px-4 py-3 text-right">Items</th>
            <th scope="col" className="px-4 py-3 text-right">Amount</th>
            <th scope="col" className="px-4 py-3">Status</th>
            <th scope="col" className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {orders.map((o) => (
            <tr key={o.id} className="hover:bg-slate-50" data-testid="order-row">
              <td className="whitespace-nowrap px-4 py-3 font-medium">{o.orderReference}</td>
              <td className="px-4 py-3 text-slate-600">{o.customer?.name ?? <span className="text-slate-400">No customer</span>}</td>
              {!compact && <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatDateTime(o.createdAt)}</td>}
              <td className="px-4 py-3 text-right">{o.itemCount}</td>
              <td className="px-4 py-3 text-right">{formatMoney(o.totalAmount)}</td>
              <td className="px-4 py-3"><StatusBadge status={o.status} /></td>
              <td className="px-4 py-3 text-right"><Link className="whitespace-nowrap font-medium text-blue-600 hover:underline" to={`/orders/${o.id}`} aria-label={`View details for ${o.orderReference}`}>View Details</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
