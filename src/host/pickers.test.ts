import { afterEach, describe, expect, it, vi } from 'vitest';
import * as vscode from 'vscode';
import { ALL_PROJECTS } from '../protocol';
import { MANAGE_SOURCES, pickProject, pickProjectsForInstall, pickSingleProject, pickSource, pickVersion } from './pickers';

type Item = vscode.QuickPickItem & { value?: string; detail?: string };

const showQuickPick = vi.mocked(vscode.window.showQuickPick);
const createQuickPick = vi.mocked(vscode.window.createQuickPick);
const information = vi.mocked(vscode.window.showInformationMessage);

/** The next `createQuickPick` accepts the item `choose` finds among the items it was given (none: it is hidden). */
function acceptNextQuickPick(choose: (items: Item[]) => Item | undefined): { items: () => Item[]; active: () => Item[] } {
    const create = createQuickPick.getMockImplementation()!;
    let picker: { items: Item[]; activeItems: Item[] } | undefined;
    createQuickPick.mockImplementationOnce(() => {
        const created = create() as unknown as { items: Item[]; activeItems: Item[]; show: () => void; _autoSelect?: Item };
        const show = created.show;
        created.show = () => {
            created._autoSelect = choose(created.items);
            show();
        };
        picker = created;
        return created as never;
    });
    return { items: () => picker?.items ?? [], active: () => picker?.activeItems ?? [] };
}

/** The items the last `showQuickPick` was given. */
const shownItems = (): Item[] => (showQuickPick.mock.calls.at(-1)?.[0] ?? []) as Item[];

afterEach(() => {
    showQuickPick.mockReset();
    information.mockClear();
});

describe('pickProject', () => {
    const projects = [{ name: 'Lib', path: '/w/Lib/Lib.csproj' }, { name: 'App', path: '/w/App/App.csproj' }];

    it('says that there are no projects and answers nothing', async () => {
        await expect(pickProject([], '')).resolves.toBeUndefined();
        expect(information).toHaveBeenCalledWith('nUIget: No .NET projects found in this workspace.');
    });

    it('several projects: All Projects first, then the projects by name, the current one active; accept answers its value', async () => {
        const picker = acceptNextQuickPick(items => items.find(item => item.label === 'App'));
        await expect(pickProject(projects, '/w/Lib/Lib.csproj')).resolves.toBe('/w/App/App.csproj');
        expect(picker.items().map(item => item.value ?? item.kind)).toEqual([ALL_PROJECTS, vscode.QuickPickItemKind.Separator, '/w/App/App.csproj', '/w/Lib/Lib.csproj']);
        expect(picker.active().map(item => item.value)).toEqual(['/w/Lib/Lib.csproj']);
    });

    it('one project offers no All Projects; hiding the picker answers nothing', async () => {
        const picker = acceptNextQuickPick(() => undefined);
        await expect(pickProject(projects.slice(0, 1), '')).resolves.toBeUndefined();
        expect(picker.items().map(item => item.value)).toEqual(['/w/Lib/Lib.csproj']);
    });
});

describe('pickSource', () => {
    it('offers All Sources, the enabled sources and the settings entry, and answers the value chosen', async () => {
        showQuickPick.mockImplementationOnce(async items => (items as Item[])[1]);
        const sources = [{ name: 'nuget.org', url: 'https://api.nuget.org/v3/index.json', enabled: true }, { name: 'Off', url: 'https://off.example/v3/index.json', enabled: false }];
        await expect(pickSource(sources, 'all')).resolves.toBe('https://api.nuget.org/v3/index.json');
        expect(shownItems().map(item => item.value)).toEqual(['all', 'https://api.nuget.org/v3/index.json', MANAGE_SOURCES]);
        expect(shownItems()[0].picked).toBe(true);
    });
});

describe('pickVersion', () => {
    it('says that there are no versions and answers nothing', async () => {
        await expect(pickVersion('Serilog', [])).resolves.toBeUndefined();
        expect(information).toHaveBeenCalledWith('nUIget: No versions of Serilog were found.');
        expect(showQuickPick).not.toHaveBeenCalled();
        expect(createQuickPick).not.toHaveBeenCalled();
    });

    it('marks the installed version and answers the version chosen', async () => {
        const picker = acceptNextQuickPick(items => items[0]);
        await expect(pickVersion('Serilog', ['3.1.1', '3.0.0'], '3.0.0')).resolves.toBe('3.1.1');
        expect(picker.items().map(item => item.description)).toEqual(['', '(installed)']);
    });

    /** Versions newest first: `9.<n>.0` for n from count - 1 down to 0. */
    const versionsOf = (count: number): string[] => Array.from({ length: count }, (_, index) => `9.${count - 1 - index}.0`);

    /** The next `createQuickPick`, shown without an answer: the case accepts and hides it itself, as a user would. */
    function holdNextQuickPick() {
        const create = createQuickPick.getMockImplementation()!;
        let picker: { items: Item[]; activeItems: Item[]; selectedItems: Item[]; dispose: ReturnType<typeof vi.fn>; onDidAccept: ReturnType<typeof vi.fn>; onDidHide: ReturnType<typeof vi.fn> } | undefined;
        createQuickPick.mockImplementationOnce(() => {
            const created = create() as unknown as NonNullable<typeof picker> & { show: () => void };
            created.show = () => undefined;
            picker = created;
            return created as never;
        });
        const held = () => {
            if (picker === undefined) {
                throw new Error('no quick pick was created');
            }
            return picker;
        };
        return {
            items: () => held().items,
            active: () => held().activeItems,
            disposed: () => held().dispose.mock.calls.length > 0,
            accept: (item: Item) => {
                held().selectedItems = [item];
                (held().onDidAccept.mock.calls[0][0] as () => void)();
            },
            hide: () => (held().onDidHide.mock.calls[0][0] as () => void)(),
        };
    }

    it('lists 50 versions or fewer whole, with no Show All item and no separator (UX-P6.fix-4)', async () => {
        const picker = acceptNextQuickPick(items => items[0]);
        await expect(pickVersion('Serilog', versionsOf(50))).resolves.toBe('9.49.0');
        expect(picker.items()).toHaveLength(50);
        expect(picker.items().some(item => item.kind === vscode.QuickPickItemKind.Separator || item.label === 'Show All')).toBe(false);
    });

    it('lists the newest 50, then the installed version beyond them marked, then a separator and Show All, always shown (UX-P6.fix-4)', async () => {
        const versions = versionsOf(60);
        const picker = acceptNextQuickPick(() => undefined);
        await expect(pickVersion('Serilog', versions, versions[55])).resolves.toBeUndefined();
        const items = picker.items();
        expect(items).toHaveLength(53);
        expect(items.slice(0, 50).map(item => item.label)).toEqual(versions.slice(0, 50));
        expect(items[50]).toMatchObject({ label: versions[55], description: '(installed)' });
        expect(items[51].kind).toBe(vscode.QuickPickItemKind.Separator);
        expect(items[52]).toMatchObject({ label: 'Show All', alwaysShow: true });
        expect(items[52].description).toBeUndefined();
    });

    it('Show All lists every version in the same pick, answers nothing yet, and the version chosen next is the answer (UX-P6.fix-4)', async () => {
        const versions = versionsOf(60);
        const picker = holdNextQuickPick();
        const answer = pickVersion('Serilog', versions, versions[55]);
        picker.accept(picker.items().at(-1)!);
        expect(picker.disposed()).toBe(false);
        expect(picker.items().map(item => item.label)).toEqual(versions);
        expect(picker.items().filter(item => item.description === '(installed)').map(item => item.label)).toEqual([versions[55]]);
        expect(picker.active().map(item => item.label)).toEqual([versions[50]]);
        picker.accept(picker.items()[57]);
        await expect(answer).resolves.toBe(versions[57]);
        expect(picker.disposed()).toBe(true);
    });

    it('hiding the pick after Show All answers nothing (UX-P6.fix-4)', async () => {
        const picker = holdNextQuickPick();
        const answer = pickVersion('Serilog', versionsOf(60));
        picker.accept(picker.items().at(-1)!);
        picker.hide();
        await expect(answer).resolves.toBeUndefined();
    });
});

describe('pickProjectsForInstall', () => {
    const projects = [{ name: 'Lib', path: '/w/Lib/Lib.csproj' }, { name: 'App', path: '/w/App/App.csproj' }];

    it('pre-picks the projects without the package, shows where it is installed, and answers the paths chosen', async () => {
        showQuickPick.mockImplementationOnce(async items => (items as Item[]).filter(item => item.picked) as never);
        const chosen = await pickProjectsForInstall('Serilog', projects, new Map([['/w/App/App.csproj', '3.0.0']]));
        expect(chosen).toEqual(['/w/Lib/Lib.csproj']);
        expect(shownItems().map(item => [item.label, item.description, item.picked])).toEqual([['App', '(installed 3.0.0)', false], ['Lib', '', true]]);
    });

    it('an empty pick, or no projects, answers nothing', async () => {
        showQuickPick.mockImplementationOnce(async () => [] as never);
        await expect(pickProjectsForInstall('Serilog', projects, new Map())).resolves.toBeUndefined();
        await expect(pickProjectsForInstall('Serilog', [], new Map())).resolves.toBeUndefined();
    });
});

describe('pickSingleProject', () => {
    it('one candidate answers without a pick; several are picked by name', async () => {
        await expect(pickSingleProject('t', 'p', [{ projectPath: '/a', projectName: 'A' }])).resolves.toBe('/a');
        expect(showQuickPick).not.toHaveBeenCalled();
        showQuickPick.mockImplementationOnce(async items => (items as Item[])[1]);
        await expect(pickSingleProject('t', 'p', [{ projectPath: '/b', projectName: 'B', version: '2.0.0' }, { projectPath: '/a', projectName: 'A' }])).resolves.toBe('/b');
        expect(shownItems().map(item => [item.label, item.description])).toEqual([['A', ''], ['B', '2.0.0']]);
    });
});
