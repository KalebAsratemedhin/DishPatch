'use client';

import { Badge } from '@dishpatch/ui/components/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@dishpatch/ui/components/card';
import { Skeleton } from '@dishpatch/ui/components/skeleton';
import { useGetGatewayInfoQuery } from '@/store/api/system-api';

/** Shows whether the browser can reach the API gateway (exercises RTK Query end to end). */
export function SystemStatus() {
  const { data, isLoading, isError } = useGetGatewayInfoQuery();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          API gateway
          {isLoading ? null : isError ? (
            <Badge variant="destructive">unreachable</Badge>
          ) : (
            <Badge variant="success">connected</Badge>
          )}
        </CardTitle>
        <CardDescription>
          On free hosting a sleeping gateway can take up to a minute to answer.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-5 w-64" />
        ) : data ? (
          <ul className="flex flex-wrap gap-2">
            {data.routes.map((route) => (
              <li key={route}>
                <Badge variant="outline" className="font-mono">
                  {route}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Start the backend with pnpm dev.</p>
        )}
      </CardContent>
    </Card>
  );
}
