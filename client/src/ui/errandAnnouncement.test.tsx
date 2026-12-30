import { CHAIRS } from '@retroquack/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { ErrandAnnouncement } from './ErrandAnnouncement.tsx';
import { es } from './es.ts';

afterEach(cleanup);

describe('the announcement of a walk', () => {
  it('names the object while the person walks to it, and says nothing otherwise', () => {
    const bridge = new OfficeBridge();
    render(<ErrandAnnouncement bridge={bridge} />);
    const said = () => screen.getByRole('status').textContent;
    expect(said()).toBe('');
    act(() => bridge.update({ heading: 'cabinet' }));
    expect(said()).toBe(es.walkingTo(es.objects.cabinet.name));
    act(() => bridge.update({ heading: null }));
    expect(said()).toBe('');
  });

  it('tells the chairs apart by their colour', () => {
    const bridge = new OfficeBridge();
    render(<ErrandAnnouncement bridge={bridge} />);
    const said = CHAIRS.map(({ id }) => {
      act(() => bridge.update({ heading: id }));
      return screen.getByRole('status').textContent;
    });
    expect(said).toEqual(['morada', 'roja', 'verde'].map((colour) => es.walkingTo(`Silla con ruedas ${colour}`)));
  });

  it('says why a walk was refused on the way', () => {
    const bridge = new OfficeBridge();
    render(<ErrandAnnouncement bridge={bridge} />);
    act(() => bridge.update({ refusal: { id: 'redChair', reason: es.chair.taken } }));
    expect(screen.getByRole('status').textContent).toBe(es.refusedOnTheWay(`${es.objects.chair.name} roja`, es.chair.taken));
  });
});
