document.addEventListener('DOMContentLoaded', function() {
    // --- Configuration ---
    const wellPointsPath = '/data/mh_goa.geojson';
    const wellCSVPath = '/data/DWLR_MAHARASHTRA_AND_GOA.csv';
    const stateBoundaryPath = '/data/state_boundary.geojson';
    const districtBoundaryPath = '/data/district_boundary.geojson';
    const nationalBoundaryPath = '/data/national_boundary.geojson';
    const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwYz0qXjiJD3k6vIuJ5eNdthQV4Tf14EyiyuT8VTE0-NWN-aoY5qZXBBzUDK2LZjGsL/exec"; 
    const STREAMLIT_DASHBOARD_URL = "https://groundwater-dashboard-map-my-water.streamlit.app/";
    const homeCenter = [78.9629, 22.5937];
    const homeZoom = 4;
    
    let allWellPoints = null, stateBoundaries = null, districtBoundaries = null;

    const map = new maplibregl.Map({
        container: 'map',
        style: { version: 8, sources: { 'esri-satellite': { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256 }}, layers: [{ id: 'esri-satellite', type: 'raster', source: 'esri-satellite' }] },
        center: homeCenter, zoom: homeZoom
    });
    
    // --- UI Element Selectors (Sidebar elements removed) ---
    const wellBottomSheet = document.getElementById('wellBottomSheet');
    const bottomSheetWellNo = document.getElementById('bottomSheetWellNo');
    const bottomSheetLocation = document.getElementById('bottomSheetLocation');
    const bottomSheetWaterLevel = document.getElementById('bottomSheetWaterLevel');
    const bottomSheetTrend = document.getElementById('bottomSheetTrend');
    const bottomSheetTimestamp = document.getElementById('bottomSheetTimestamp');
    const viewFullHistoryBtn = document.getElementById('viewFullHistoryBtn');
    const stateFilter = document.getElementById('stateFilter');
    const districtFilter = document.getElementById('districtFilter');
    const blockFilter = document.getElementById('blockFilter');
    const wellFilter = document.getElementById('wellFilter');

    function closeBottomSheet() {
        if (wellBottomSheet) {
            wellBottomSheet.classList.remove('visible');
            wellBottomSheet.style.transform = 'translateY(100%)';
        }
    }

    map.on('click', (e) => {
        if (wellBottomSheet.classList.contains('visible') && !wellBottomSheet.contains(e.originalEvent.target)) {
            const features = map.queryRenderedFeatures(e.point, { layers: ['wellPointsLayer'] });
            if (features.length === 0) {
                closeBottomSheet();
            }
        }
    });

    async function fetchWellData(wellNo) {
        if (!APPS_SCRIPT_URL.startsWith('http')) {
            return { error: "API URL not configured." };
        }
        const apiUrl = `${APPS_SCRIPT_URL}?wellNo=${wellNo}`;
        try {
            const response = await fetch(apiUrl);
            if (!response.ok) throw new Error(`API Status: ${response.status}`);
            return await response.json();
        } catch (error) {
            console.error("Error fetching well data:", error);
            return { error: "Failed to fetch data." };
        }
     }

    async function showWellPopup(feature) {
        if (!feature || !feature.properties) return;
        const props = feature.properties;
        const wellNo = props.WellNo || 'N/A';
        const village = props.Village || ''; const block = props.Block || '';
        const district = props.District || ''; const state = props.State || '';
        
        bottomSheetWellNo.textContent = `Well: ${wellNo.trim()}`;
        bottomSheetLocation.textContent = `${village}, ${block}, ${district}, ${state}`.replace(/^,|,$/g, '').replace(/, ,/g, ',');
        bottomSheetWaterLevel.textContent = '...';
        bottomSheetTrend.style.display = 'flex';
        bottomSheetTrend.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> <span>Loading...</span>`;
        wellBottomSheet.classList.add('visible');
        wellBottomSheet.style.transform = 'translateY(0)';


        const liveData = await fetchWellData(wellNo.trim());
        if (liveData && !liveData.error) {
            bottomSheetWaterLevel.textContent = liveData.latestGWL.toFixed(2);
            bottomSheetTimestamp.textContent = `As of: ${liveData.asOfDate}`;
            bottomSheetTrend.style.display = 'none';
        } else {
            bottomSheetWaterLevel.textContent = 'N/A';
            bottomSheetTrend.innerHTML = `<span>Data not available</span>`;
        }
        
        viewFullHistoryBtn.onclick = () => {
            const url = `${STREAMLIT_DASHBOARD_URL}?wellNo=${wellNo.trim()}`;
            window.open(url, '_blank');
        };
    }
    
    function zoomToFeature(name, level) {
        if (!name) return;
        let featuresSource, propertyName;
        if (level === 'State' && stateBoundaries) {
            featuresSource = stateBoundaries.features;
            propertyName = 'ST_NM'; 
        } else if (level === 'District' && districtBoundaries) {
            featuresSource = districtBoundaries.features;
            propertyName = 'DISTRICT'; 
        } else if (level === 'Block') {
            const blockWells = allWellPoints.features.filter(f => f.properties.Block && f.properties.Block.trim().toLowerCase() === name.trim().toLowerCase());
            if (blockWells.length > 0) {
                const featureCollection = turf.featureCollection(blockWells);
                const bbox = turf.bbox(featureCollection);
                map.fitBounds(bbox, { padding: 80, maxZoom: 12 });
            }
            return;
        } else {
            return;
        }
        const feature = featuresSource.find(f => 
            f.properties[propertyName] && f.properties[propertyName].trim().toLowerCase() === name.trim().toLowerCase()
        );
        if (feature) {
            const bbox = turf.bbox(feature);
            map.fitBounds(bbox, { padding: 40 });
        }
    }

    map.on('load', async () => {
        try {
            const [
                wellPointsResponse, 
                wellCSVResponse,
                stateBoundaryResponse,
                districtBoundaryResponse,
                nationalBoundaryResponse
            ] = await Promise.all([
                fetch(wellPointsPath),
                fetch(wellCSVPath),
                fetch(stateBoundaryPath),
                fetch(districtBoundaryPath),
                fetch(nationalBoundaryPath)
            ]);

            const wellPointsGeoJSON = await wellPointsResponse.json();
            const wellCSVText = await wellCSVResponse.text();
            stateBoundaries = await stateBoundaryResponse.json();
            districtBoundaries = await districtBoundaryResponse.json();
            const nationalData = await nationalBoundaryResponse.json();

            const parsedCSV = Papa.parse(wellCSVText, { header: true, skipEmptyLines: true });
            const wellDetailsMap = new Map(parsedCSV.data.map(row => row.WellNo ? [row.WellNo.trim(), row] : null).filter(Boolean));
            
            wellPointsGeoJSON.features.forEach(feature => {
                if(feature.properties && feature.properties.WellNo) {
                    const wellNo = feature.properties.WellNo.trim();
                    const details = wellDetailsMap.get(wellNo);
                    if (details) {
                        Object.assign(feature.properties, details);
                    }
                }
            });

            allWellPoints = wellPointsGeoJSON;

            map.addSource('nationalBoundarySrc', { type: 'geojson', data: nationalData });
            map.addLayer({ id: 'nationalBoundary', type: 'line', source: 'nationalBoundarySrc', paint: { 'line-color': '#ef4444', 'line-width': 2 } });

            map.addSource('stateBoundarySrc', { type: 'geojson', data: stateBoundaries });
            map.addLayer({ id: 'stateBoundary', type: 'line', source: 'stateBoundarySrc', paint: { 'line-color': '#0ea5a4', 'line-width': 1.5 }, layout: { visibility: 'visible' } });

            map.addSource('districtBoundarySrc', { type: 'geojson', data: districtBoundaries });
            map.addLayer({ id: 'districtBoundary', type: 'line', source: 'districtBoundarySrc', paint: { 'line-color': '#06b6d4', 'line-width': 1 }, layout: { visibility: 'visible' } });

            map.addSource('wellPointsSrc', { type: 'geojson', data: allWellPoints });
            map.addLayer({
                id: 'wellPointsLayer',
                type: 'circle',
                source: 'wellPointsSrc',
                paint: { 'circle-color': '#00d4ff', 'circle-radius': 5, 'circle-stroke-width': 1, 'circle-stroke-color': '#fff' }
            });
            
            populateStateFilter();
            
            map.on('click', 'wellPointsLayer', (e) => {
                e.preventDefault();
                showWellPopup(e.features[0]);
            });

        } catch (error) {
            console.error("Error loading or processing data:", error);
        }
    });

    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabPanes = document.querySelectorAll('.tab-pane');
    tabButtons.forEach(button => {
        button.addEventListener('click', () => {
            tabButtons.forEach(btn => btn.classList.remove('active'));
            tabPanes.forEach(pane => pane.classList.remove('active'));
            button.classList.add('active');
            document.getElementById(button.getAttribute('data-tab')).classList.add('active');
        });
    });

    function populateStateFilter() {
        if (!allWellPoints) return;
        const states = [...new Set(allWellPoints.features.map(f => f.properties.State))].filter(Boolean).sort();
        states.forEach(state => stateFilter.add(new Option(state, state)));
    }
    stateFilter.addEventListener('change', () => {
        const selectedState = stateFilter.value;
        resetFilters(['district', 'block', 'well']);
        if (selectedState) {
            map.setFilter('wellPointsLayer', ['==', 'State', selectedState]);
            zoomToFeature(selectedState, 'State');
            const features = allWellPoints.features.filter(f => f.properties.State === selectedState);
            const districts = [...new Set(features.map(f => f.properties.District))].filter(Boolean).sort();
            populateDropdown(districtFilter, districts);
            districtFilter.disabled = false;
        } else {
            map.setFilter('wellPointsLayer', null);
            map.flyTo({ center: homeCenter, zoom: homeZoom });
        }
    });
    districtFilter.addEventListener('change', () => {
        const selectedState = stateFilter.value;
        const selectedDistrict = districtFilter.value;
        resetFilters(['block', 'well']);
        if (selectedDistrict) {
            map.setFilter('wellPointsLayer', ['all', ['==', 'State', selectedState], ['==', 'District', selectedDistrict]]);
            zoomToFeature(selectedDistrict, 'District');
            const features = allWellPoints.features.filter(f => f.properties.State === selectedState && f.properties.District === selectedDistrict);
            const blocks = [...new Set(features.map(f => f.properties.Block))].filter(Boolean).sort();
            populateDropdown(blockFilter, blocks);
            blockFilter.disabled = false;
        } else {
             map.setFilter('wellPointsLayer', ['==', 'State', selectedState]);
             zoomToFeature(selectedState, 'State');
        }
    });
    blockFilter.addEventListener('change', () => {
        const selectedState = stateFilter.value;
        const selectedDistrict = districtFilter.value;
        const selectedBlock = blockFilter.value;
        resetFilters(['well']);
        if (selectedBlock) {
            map.setFilter('wellPointsLayer', ['all', ['==', 'State', selectedState], ['==', 'District', selectedDistrict], ['==', 'Block', selectedBlock]]);
            zoomToFeature(selectedBlock, 'Block');
            const features = allWellPoints.features.filter(f => f.properties.State === selectedState && f.properties.District === selectedDistrict && f.properties.Block === selectedBlock);
            const wells = features.map(f => f.properties.WellNo.trim()).sort();
            populateDropdown(wellFilter, wells);
            wellFilter.disabled = false;
        } else {
             map.setFilter('wellPointsLayer', ['all', ['==', 'State', selectedState], ['==', 'District', selectedDistrict]]);
             zoomToFeature(selectedDistrict, 'District');
        }
    });
    wellFilter.addEventListener('change', () => {
        const selectedWell = wellFilter.value;
        if(selectedWell) {
            const wellFeature = allWellPoints.features.find(f => f.properties.WellNo.trim() === selectedWell);
            if (wellFeature) {
                map.flyTo({ center: wellFeature.geometry.coordinates, zoom: 14 });
                showWellPopup(wellFeature);
            }
        }
    });
    function populateDropdown(selectElement, items) {
        items.forEach(item => selectElement.add(new Option(item, item)));
    }
    function resetFilters(filterLevels) {
        filterLevels.forEach(level => {
            const element = document.getElementById(`${level}Filter`);
            element.innerHTML = `<option value="">Select ${level.charAt(0).toUpperCase() + level.slice(1)}</option>`;
            element.disabled = true;
        });
    }

    const wellSearchForm = document.getElementById('wellSearchForm');
    const wellSearchInput = document.getElementById('wellSearchInput');
    if (wellSearchForm) {
        wellSearchForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const searchTerm = wellSearchInput.value.trim();
            if (!searchTerm || !allWellPoints) return;
            const foundWell = allWellPoints.features.find(feature => 
                feature.properties.WellNo && feature.properties.WellNo.trim().toLowerCase() === searchTerm.toLowerCase()
            );
            if (foundWell) {
                map.flyTo({ center: foundWell.geometry.coordinates, zoom: 14 });
                showWellPopup(foundWell);
            } else {
                alert("Well number not found.");
            }
        });
    }
    
    // --- UI Control Listeners ---
    document.getElementById('homeBtn').addEventListener('click', () => map.flyTo({ center: homeCenter, zoom: homeZoom }));
    
    // Swipe/Drag to close logic for the bottom sheet
    let isDragging = false, startY = 0, startHeight = 0;
    const grabber = document.querySelector('.bottom-sheet-grabber');

    function onPointerDown(e) {
        isDragging = true;
        startY = e.pageY || e.touches[0].pageY;
        startHeight = wellBottomSheet.clientHeight;
        wellBottomSheet.style.transition = 'none';
    }

    function onPointerMove(e) {
        if (!isDragging) return;
        const currentY = e.pageY || e.touches[0].pageY;
        let deltaY = currentY - startY;
        if (deltaY < 0) deltaY = 0; 
        wellBottomSheet.style.transform = `translateY(${deltaY}px)`;
    }

    function onPointerUp(e) {
        if (!isDragging) return;
        isDragging = false;
        wellBottomSheet.style.transition = 'transform 0.3s ease-out';
        const endY = e.pageY || startY;
        const deltaY = endY - startY;
        if (deltaY > startHeight / 3) {
            closeBottomSheet();
        } else {
            wellBottomSheet.style.transform = 'translateY(0)';
        }
    }

    if (grabber) {
        grabber.addEventListener('mousedown', onPointerDown);
        document.addEventListener('mousemove', onPointerMove);
        document.addEventListener('mouseup', onPointerUp);
        grabber.addEventListener('touchstart', onPointerDown, { passive: true });
        document.addEventListener('touchmove', onPointerMove, { passive: true });
        document.addEventListener('touchend', onPointerUp);
    }
});

