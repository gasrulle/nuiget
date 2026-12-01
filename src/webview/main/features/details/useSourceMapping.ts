import { useEffect, useState } from 'react';
import type { PackageSourceMapping } from '../../../../protocol';
import { useMessageBus } from '../../../shared/bus/useMessageBus';
import { useSession } from '../../../shared/store/session';

const NONE: ReadonlyMap<string, PackageSourceMapping> = new Map();

/**
 * The package source mapping of `packageId` (UX-P5.10b, G8; ADR-009 d.5), the one webview caller of `package/sourceMapping`:
 * without `projectPaths` one ask for the directory the pane's own reads use, its answer under the key `''`; with them one ask per
 * project, each under its path. It asks again when the committed project changes and on the rule of the sources slice (an
 * invalidation whose scope is `sources` or that lists a `sources:` key), keeping the answers it has for the same package until the
 * new ones arrive. A rejected or unanswered ask has no entry: unknown, never "not mapped". `undefined` asks nothing.
 */
export function useSourceMapping(packageId: string | undefined, projectPaths?: readonly string[]): ReadonlyMap<string, PackageSourceMapping> {
    const bus = useMessageBus();
    const selected = useSession().committed?.selectedProject;
    const [asks, setAsks] = useState(0);
    const [answers, setAnswers] = useState({ scope: '', map: NONE });
    const scope = packageId === undefined ? '' : `${packageId.toLowerCase()}\n${selected}`;
    const targets = projectPaths?.join('\n');

    useEffect(() => bus.onEvent('resources/invalidated', event => {
        if (event.scope.kind === 'sources' || event.keys.some(({ key }) => key.startsWith('sources:'))) {
            setAsks(count => count + 1);
        }
    }), [bus]);

    useEffect(() => {
        if (packageId === undefined) {
            return undefined;
        }
        const controller = new AbortController();
        const settle = (target: string, mapping?: PackageSourceMapping): void => setAnswers(previous => {
            const map = new Map(previous.scope === scope ? previous.map : NONE);
            if (mapping === undefined) {
                map.delete(target);
            } else {
                map.set(target, mapping);
            }
            return { scope, map };
        });
        for (const projectPath of targets === undefined ? [undefined] : targets === '' ? [] : targets.split('\n')) {
            bus.request('package/sourceMapping', projectPath === undefined ? { packageId } : { packageId, projectPath }, { signal: controller.signal }).then(
                ({ result }) => settle(projectPath ?? '', result.mapping),
                () => {
                    if (!controller.signal.aborted) {
                        settle(projectPath ?? '');
                    }
                },
            );
        }
        return () => controller.abort();
    }, [bus, packageId, scope, targets, asks]);

    return answers.scope === scope ? answers.map : NONE;
}
