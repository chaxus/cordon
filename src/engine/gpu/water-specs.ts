/**
 * 海面和码头地面的规格（都是新写的：world/sea.ts、world/apron.ts）。共用的光照（water-light.wgsl）是按 three r180 的顺序
 * 写的：直射（太阳 + 点光，漫反射与高光分开）→ IBL（多次散射）。
 */

import type { CustomSpec } from './custom';
import waterLightWgsl from './wgsl/water/water-light.wgsl?raw';
import seaWgsl from './wgsl/water/sea.wgsl?raw';
import apronWgsl from './wgsl/water/apron.wgsl?raw';

/** 两者共用：直射光分项、IBL、阴影。 */
const WATER_LIGHT = waterLightWgsl;

/** world/sea.ts buildSea：海面（新写的，见 water/sea.wgsl；直射光分项和 IBL 用上面共用的 WATER_LIGHT）。 */
export const sea: CustomSpec = {
  key: 'sea',
  uniforms: [
    ['uRain', 'f32'],
    ['uSwell', 'f32'],
    ['uReflOn', 'f32'],
    ['uReflLod', 'f32'],
    ['uHorizon', 'vec3'],
    ['uHorizonAway', 'vec3'],
    ['uBreakwater', 'vec4'],
    ['uGate', 'vec4'],
    ['uLevel', 'vec4'],
    ['uHull', 'vec4'],
    ['uGrid', 'vec4x2'],
    ['uLayers', 'vec4x2'],
    ['uScroll', 'vec4x3'],
    ['uHullW', 'vec4x4'],
    ['uWaveA', 'vec4x14'],
    ['uWaveB', 'vec4x14'],
    ['uReflMatrix', 'mat4'],
  ],
  textures: ['uDetail', 'uDetailN', 'uRefl'],
  attributes: [],
  code: WATER_LIGHT + seaWgsl,
};

/** world/apron.ts buildApron：码头地面（新写的，见 water/apron.wgsl；光照用上面共用的 WATER_LIGHT）。 */
export const apron: CustomSpec = {
  key: 'apron',
  uniforms: [
    ['uTime', 'f32'],
    ['uRain', 'f32'],
    ['uWetG', 'f32'],
    ['uReflOn', 'f32'],
    ['uReflLod', 'f32'],
    ['uApronX', 'f32'],
    ['uBay', 'f32'],
    ['uWater', 'vec4'],
    ['uMaskRect', 'vec4'],
    ['uMarkRect', 'vec4'],
    ['uReflMatrix', 'mat4'],
  ],
  textures: ['uMask', 'uMarks', 'uDetail', 'uDetailN', 'uRefl'],
  attributes: [],
  code: WATER_LIGHT + apronWgsl,
};
