import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@dishpatch/ui/components/card';

/** Stand-in for screens built in later phases. */
export function Placeholder({ title, phase }: { title: string; phase: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>Built in {phase}.</CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        The layout, navigation and data layer for this area are in place.
      </CardContent>
    </Card>
  );
}
