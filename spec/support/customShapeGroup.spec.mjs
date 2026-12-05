import { Component } from '../../src/model/component.js';
import { ComponentGroup } from '../../src/model/componentGroup.js';
import { DataTypes } from '../../src/controller/layoutController.js';
import { LayoutLayer } from '../../src/model/layoutLayer.js';

describe('Component.fromComponent with a ComponentGroup (issue #85)', function() {
  let savedRBush;

  beforeAll(function() {
    // Mock by hand, not with spyOn: spy cleanup would leave this mock behind for later suites.
    savedRBush = window.RBush;
    window.RBush = function RBush() {
      return jasmine.createSpyObj('RBush', ['insert', 'remove', 'clear', 'search']);
    };
  });

  afterAll(function() {
    window.RBush = savedRBush;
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

  it('places a custom shape by its requested width, not the manifest width', function() {
    const layer = new LayoutLayer();
    const group = new ComponentGroup();
    group.addComponent({
      getBounds: () => ({ minX: 0, minY: 0, maxX: 100, maxY: 20 }),
      connections: []
    });
    spyOn(group, 'getPose').and.returnValue({ x: 50, y: 10, angle: 0 });
    // Same as the manifest's "shape" entry: 16 wide, but the user asked for 640.
    const shape = { alias: 'shape', type: DataTypes.SHAPE, width: 16, height: 16, connections: [] };

    const comp = Component.fromComponent(shape, group, layer, { color: '#000000', width: 640, height: 40, units: 'studs', shape: 'rectangle' });
    // 50 (group center) + 100/2 + 640/2 = 420, so the shape's left edge (100) touches the group's right edge
    expect(comp.position.x).toBeCloseTo(420, 3);
    expect(comp.position.y).toBeCloseTo(10, 3);
  });
});
