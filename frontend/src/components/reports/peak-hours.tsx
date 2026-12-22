import type { MerchantReport } from '@dishpatch/contracts';
import { count } from '@/lib/reports';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hourLabel = (hour: number) => String(hour).padStart(2, '0');

/** Orders by weekday and hour: the darker, the busier. */
export function PeakHours({ hours }: { hours: NonNullable<MerchantReport['hours']> }) {
  if (hours.length === 0) return <p className="text-muted-foreground">No orders in these days.</p>;
  const orders = new Map(hours.map((h) => [`${h.weekday}-${h.hour}`, h.orders]));
  const highest = Math.max(...hours.map((h) => h.orders));
  // Hours nobody ever orders in, before and after the rest, only take up room.
  const first = Math.min(...hours.map((h) => h.hour));
  const last = Math.max(...hours.map((h) => h.hour));
  const shown = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full table-fixed border-separate border-spacing-0.5 text-xs tabular-nums">
        <caption className="sr-only">Orders by weekday and hour</caption>
        <thead className="text-muted-foreground">
          <tr>
            <th className="w-10">
              <span className="sr-only">Day</span>
            </th>
            {shown.map((hour) => (
              <th key={hour} className="w-9 pb-1 font-normal">
                {hourLabel(hour)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DAYS.map((day, i) => (
            <tr key={day}>
              <th className="pr-2 text-left font-normal text-muted-foreground">{day}</th>
              {shown.map((hour) => {
                const n = orders.get(`${i + 1}-${hour}`) ?? 0;
                const share = n / highest;
                return (
                  <td
                    key={hour}
                    title={`${day} ${hourLabel(hour)}:00–${hourLabel((hour + 1) % 24)}:00 · ${count(n)} ${n === 1 ? 'order' : 'orders'}`}
                    className="h-9 rounded-[4px] text-center hover:outline-2 hover:outline-foreground/40"
                    style={{
                      background: n
                        ? `color-mix(in oklab, var(--chart-1) ${Math.round(12 + share * 88)}%, var(--card))`
                        : 'color-mix(in oklab, var(--muted) 45%, var(--card))',
                      color: share > 0.72 ? 'var(--primary-foreground)' : 'var(--foreground)',
                    }}
                  >
                    {n > 0 ? count(n) : <span className="sr-only">0</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
