import {describe,expect,it} from 'vitest';
import {buildIrrigationValveSchedule} from '../irrigation-valve-schedule';
describe('event-based irrigation valve schedule',()=>{
 const zones=[{id:'z1',name:'North block',areaHa:1,flowLps:5,pressureBar:2},{id:'z2',name:'South block',areaHa:1,flowLps:10,pressureBar:2.5}];
 const event={date:'2026-06-10',grossVolumeM3:300};
 it('allocates zone volumes and schedules sequential runtimes inside the operating window',()=>{
  const r=buildIrrigationValveSchedule({zones,event,fieldAreaHa:2,startTime:'06:00',availableWindowHours:13,mode:'sequential',pumpCapacityM3h:40});
  expect(r.rows[0].volumeM3).toBe(150);expect(r.rows[1].volumeM3).toBe(150);
  expect(r.requiredPumpFlowM3h).toBe(36);expect(r.windowPass).toBe(true);
  expect(r.rows[1].startTime).toBe('14:20');
 });
 it('checks simultaneous pump flow and operating window',()=>{
  const r=buildIrrigationValveSchedule({zones,event,fieldAreaHa:2,startTime:'06:00',availableWindowHours:2,mode:'simultaneous',pumpCapacityM3h:30});
  expect(r.requiredPumpFlowM3h).toBe(54);expect(r.pumpCapacityPass).toBe(false);expect(r.windowPass).toBe(false);
 });
 it('rejects invalid time, zone area and flow',()=>{
  expect(()=>buildIrrigationValveSchedule({zones,event,fieldAreaHa:2,startTime:'25:00',availableWindowHours:10,mode:'sequential'})).toThrow(/HH:MM/);
  expect(()=>buildIrrigationValveSchedule({zones:[{...zones[0],areaHa:3}],event,fieldAreaHa:2,startTime:'06:00',availableWindowHours:10,mode:'sequential'})).toThrow(/exceed/);
  expect(()=>buildIrrigationValveSchedule({zones:[{...zones[0],flowLps:0}],event,fieldAreaHa:2,startTime:'06:00',availableWindowHours:10,mode:'sequential'})).toThrow(/positive/);
  expect(()=>buildIrrigationValveSchedule({zones,event,fieldAreaHa:2,startTime:'06:00',availableWindowHours:10,mode:'' as any})).toThrow(/Select sequential/);
 });
});
