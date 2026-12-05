import { Component } from '../../src/model/component.js';
import { ComponentGroup } from '../../src/model/componentGroup.js';
import { DataTypes } from '../../src/controller/layoutController.js';
import { LayoutLayer } from '../../src/model/layoutLayer.js';

describe('Component.fromComponent with a ComponentGroup (issue #85)', function() {
  beforeAll(function() {
    window.RBush = class RBush {
      constructor() {}
    };
    spyOn(window, 'RBush').and.returnValue(jasmine.createSpyObj('RBush', ['insert', 'remove', 'clear', 'search']));
  });

  it('places a connectionless custom shape next to a group instead of throwing', function() {
    const layer = new LayoutLayer();
    const group = new ComponentGroup();
    group.addComponent({
      getBounds: () => ({ minX: 0, minY: 0, maxX: 100, maxY: 20 }),
      connections: []
    });
    spyOn(group, 'getPose').and.returnValue({ x: 50, y: 10, angle: 0 });
    const shape = { alias: 'shape', type: DataTypes.SHAPE, width: 40, height: 40, connections: [] };

    let comp;
    expect(() => {
      comp = Component.fromComponent(shape, group, layer, { color: '#000000', width: 40, height: 40, units: 'studs', shape: 'rectangle' });
    }).not.toThrow();
    expect(comp).toBeTruthy();
    // 50 (group center) + 100/2 + 40/2 = 120 to the right of the group's center
    expect(comp.position.x).toBeCloseTo(120, 3);
    expect(comp.position.y).toBeCloseTo(10, 3);
  });
});
